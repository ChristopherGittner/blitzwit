import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import express from 'express';
import { createAuth } from '../src/server/auth.ts';
import { Store } from '../src/server/store.ts';
import type { SsoProvider } from '../src/shared/types.ts';

const realFetch = globalThis.fetch;
const github = {
  user: { id: 4711, login: 'octo', name: 'Octo Cat' } as Record<string, unknown>,
  emails: [] as { email: string; verified: boolean; primary: boolean }[] | null,
  challenge: '',
  tokenError: false,
};
let store: Store;
let base = '';
let auth: ReturnType<typeof createAuth>;
let server: ReturnType<ReturnType<typeof express>['listen']>;

const save = (over: Partial<SsoProvider> = {}) =>
  realFetch(`${base}/api/admin/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      smtp: null, emailSignup: false, signupDomains: [], requireApproval: false, passkeys: true,
      sso: [{ id: 'gh', kind: 'github', name: 'GitHub', issuer: '', clientId: 'cid', clientSecret: 'shh', autoCreate: true, allowedDomains: [], enabled: true, ...over }],
    }),
  });

before(async () => {
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url === 'https://github.com/login/oauth/access_token') {
      const body = init!.body as URLSearchParams;
      assert.equal(body.get('client_secret'), 'shh');
      assert.equal(createHash('sha256').update(body.get('code_verifier')!).digest('base64url'), github.challenge);
      return Response.json(github.tokenError ? { error: 'bad_verification_code' } : { access_token: 'gho_x' });
    }
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer gho_x');
    if (url === 'https://api.github.com/user') return Response.json(github.user);
    if (url === 'https://api.github.com/user/emails') return github.emails ? Response.json(github.emails) : new Response('', { status: 403 });
    throw new Error(`unexpected request to ${url}`);
  };
});
after(() => {
  globalThis.fetch = realFetch;
});

beforeEach(async () => {
  store = new Store(mkdtempSync(path.join(tmpdir(), 'bw-gh-')));
  await store.init();
  auth = createAuth(store, { limiter: () => ({ blocked: () => false, hit: () => {} }), ipOf: () => 'x' });
  const app = express();
  app.use(express.json());
  app.use('/api/auth', auth.publicRoutes);
  app.use('/api/admin', auth.adminRoutes);
  server?.close();
  server = app.listen(0);
  server.unref();
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(github, { user: { id: 4711, login: 'octo', name: 'Octo Cat' }, emails: [{ email: 'octo@example.com', verified: true, primary: true }], tokenError: false });
  assert.equal((await save()).status, 200);
});

/** Runs a whole login; returns the signed-in user or the error key. */
async function login(id = 'gh') {
  const start = await realFetch(`${base}/api/auth/sso/${id}/start`, { redirect: 'manual' });
  const to = new URL(start.headers.get('location')!, base);
  if (to.origin !== 'https://github.com') return { error: new URLSearchParams(to.hash.split('?')[1]).get('error') };
  assert.equal(to.searchParams.get('scope'), 'user:email');
  assert.equal(to.searchParams.get('redirect_uri'), `${base}/api/auth/sso/callback`);
  github.challenge = to.searchParams.get('code_challenge')!;
  const back = await realFetch(`${base}/api/auth/sso/callback?code=c&state=${to.searchParams.get('state')}`, { redirect: 'manual' });
  const q = new URLSearchParams(back.headers.get('location')!.split('?')[1]);
  if (q.get('error')) return { error: q.get('error') };
  const res = await realFetch(`${base}/api/auth/sso/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: q.get('code') }),
  });
  return { user: ((await res.json()) as { user: { id: string; username: string; displayName: string; email?: string; emailVerified?: boolean } }).user };
}

test('first GitHub login creates an account, later ones find it by account id', async () => {
  const { user } = await login();
  assert.equal(user?.username, 'octo');
  assert.equal(user?.displayName, 'Octo Cat');
  assert.equal(user?.email, 'octo@example.com');
  github.user = { id: 4711, login: 'renamed', name: null };
  assert.equal((await login()).user?.id, user?.id);
  // Someone else who took over the old username is a different person.
  github.user = { id: 9999, login: 'octo', name: null };
  github.emails = null;
  const other = (await login()).user;
  assert.ok(other && other.id !== user?.id);
  assert.equal(other.email, undefined);
});

test('only confirmed GitHub addresses connect to an existing account', async () => {
  const ada = store.createUser('ada', 'password123', 'host', 'Ada', { email: 'ada@example.com', emailVerified: true });
  github.emails = [{ email: 'ada@example.com', verified: false, primary: true }];
  assert.notEqual((await login()).user?.id, ada.id);
  github.user = { id: 1, login: 'ada2' };
  github.emails = [{ email: 'ada@example.com', verified: true, primary: true }];
  assert.equal((await login()).user?.id, ada.id);
});

test('allowed domains look at every confirmed address', async () => {
  await save({ allowedDomains: ['school.de'] });
  assert.equal((await login()).error, 'error.ssoDomain');
  github.emails = [...github.emails!, { email: 'octo@school.de', verified: true, primary: false }];
  assert.equal((await login()).user?.email, 'octo@school.de');
});

test('failed and unfinished GitHub logins', async () => {
  github.tokenError = true;
  assert.equal((await login()).error, 'error.ssoFailed');
  github.tokenError = false;
  await save({ autoCreate: false });
  assert.equal((await login()).error, 'error.ssoNoAccount');
  const bad = await realFetch(`${base}/api/auth/sso/callback?code=c&state=forged`, { redirect: 'manual' });
  assert.match(bad.headers.get('location')!, /error\.ssoFailed/);
});

test('settings: secret is needed and hidden, another kind gets a new id', async () => {
  assert.deepEqual(auth.publicConfig().sso, [{ id: 'gh', name: 'GitHub', kind: 'github' }]);
  assert.doesNotMatch(await (await realFetch(`${base}/api/admin/settings`)).text(), /shh/);
  await save({ clientSecret: '' }); // empty keeps the stored one
  assert.equal(auth.settings().sso[0].clientSecret, 'shh');
  await save({ kind: 'oidc', issuer: 'https://id.example.com', clientSecret: '' });
  assert.notEqual(auth.settings().sso[0].id, 'gh');
  assert.equal(auth.settings().sso[0].clientSecret, '');
  await save({ id: 'new', clientSecret: '' });
  assert.deepEqual(auth.publicConfig().sso, []); // GitHub without a secret can't work
  // Saved before GitHub existed.
  store.setSetting('auth', { sso: [{ id: 'g', name: 'Google', issuer: 'https://accounts.google.com', clientId: 'x', autoCreate: false, allowedDomains: [], enabled: true }] });
  assert.equal(auth.publicConfig().sso[0].kind, 'oidc');
});
