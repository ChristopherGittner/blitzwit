import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { canEdit, canView, Store } from '../src/server/store.ts';
import { sanitizeQuiz } from '../src/shared/quiz.ts';

async function mkStore() {
  const store = new Store(mkdtempSync(path.join(tmpdir(), 'bw-')));
  await store.init();
  return store;
}

test('users, logins and sessions', async () => {
  const store = await mkStore();
  assert.equal(store.userCount(), 0);
  const admin = store.createUser('Admin', 'secret123', 'admin', 'Ada');
  assert.equal(admin.username, 'admin');
  assert.throws(() => store.createUser('admin', 'secret123', 'host'), /userExists/);
  assert.throws(() => store.createUser('x', 'secret123', 'host'), /badUsername/);
  assert.throws(() => store.createUser('bob', 'short', 'host'), /weakPassword/);
  const bob = store.createUser('bob', 'secret456', 'host');

  assert.equal(store.verifyLogin('admin', 'nope'), undefined);
  assert.equal(store.verifyLogin('ADMIN', 'secret123')?.id, admin.id);

  const tok = store.createSession(bob.id);
  assert.equal(store.userForToken(tok)?.id, bob.id);
  assert.equal(store.userForToken('garbage'), undefined);

  // Disabling a user ends their sessions and blocks login.
  store.updateUser(bob.id, { disabled: true });
  assert.equal(store.userForToken(tok), undefined);
  assert.equal(store.verifyLogin('bob', 'secret456'), undefined);

  // The last active admin can't be demoted, disabled or deleted.
  assert.throws(() => store.updateUser(admin.id, { role: 'host' }), /lastAdmin/);
  assert.throws(() => store.updateUser(admin.id, { disabled: true }), /lastAdmin/);

  // Password change ends sessions.
  const s2 = store.createSession(admin.id);
  store.updateUser(admin.id, { password: 'newsecret1' });
  assert.equal(store.userForToken(s2), undefined);
  assert.ok(store.verifyLogin('admin', 'newsecret1'));
  store.close();
});

test('API tokens', async () => {
  const store = await mkStore();
  const u = store.createUser('carla', 'password1', 'host');
  const { token, info } = store.createApiToken(u.id, 'Claude');
  assert.match(token, /^bw_/);
  assert.equal(store.userForToken(token)?.id, u.id);
  assert.equal(store.listApiTokens(u.id)[0].name, 'Claude');
  assert.ok(store.listApiTokens(u.id)[0].lastUsed, 'use is recorded');
  store.deleteApiToken(u.id, info.id);
  assert.equal(store.userForToken(token), undefined);
  store.close();
});

test('quiz ownership, sharing and user deletion', async () => {
  const store = await mkStore();
  const admin = store.createUser('admin', 'password1', 'admin');
  const ann = store.createUser('ann', 'password1', 'host');
  const ben = store.createUser('ben', 'password1', 'host');
  const priv = { ...sanitizeQuiz({ title: 'Private' }), ownerId: ann.id, shared: false };
  const pub = { ...sanitizeQuiz({ title: 'Public' }), ownerId: ann.id, shared: true };
  store.saveQuiz(priv);
  store.saveQuiz(pub);

  assert.deepEqual(store.listQuizzes(ann).map((q) => q.title).sort(), ['Private', 'Public']);
  const seenByBen = store.listQuizzes(ben);
  assert.deepEqual(seenByBen.map((q) => q.title), ['Public']);
  assert.equal(seenByBen[0].mine, false);
  assert.equal(seenByBen[0].ownerName, 'ann');
  assert.equal(store.listQuizzes(admin).length, 2);

  assert.ok(canEdit(ann, ann.id));
  assert.ok(!canEdit(ben, ann.id));
  assert.ok(canEdit(admin, ann.id));
  assert.ok(canView(ben, ann.id, true));
  assert.ok(!canView(ben, ann.id, false));

  store.deleteUser(ann.id, admin.id);
  assert.equal(store.getUser(ann.id), undefined);
  assert.equal(store.getQuiz(priv.id)?.ownerId, admin.id);
  store.close();
});

test('turning sharing off hides shared quizzes and keeps the flag', async () => {
  const store = await mkStore();
  const admin = store.createUser('admin', 'password1', 'admin');
  const ann = store.createUser('ann', 'password1', 'host');
  const ben = store.createUser('ben', 'password1', 'host');
  const pub = { ...sanitizeQuiz({ title: 'Public' }), ownerId: ann.id, shared: true };
  store.saveQuiz(pub);
  assert.equal(store.sharingEnabled(), true);

  store.setSetting('sharing', { enabled: false });
  assert.deepEqual(store.listQuizzes(ben), []);
  assert.equal(store.listQuizzes(ann)[0].shared, false);
  assert.equal(store.listQuizzes(admin).length, 1);
  const seen = store.getQuiz(pub.id)!;
  assert.ok(!canView(ben, seen.ownerId, seen.shared));

  // Edits in the meantime don't lose the flag, and new quizzes can't be shared.
  store.saveQuiz({ ...seen, title: 'Edited' });
  store.saveQuiz({ ...sanitizeQuiz({ title: 'New' }), ownerId: ann.id, shared: true });
  store.setSetting('sharing', { enabled: true });
  assert.deepEqual(store.listQuizzes(ben).map((q) => q.title), ['Edited']);
  store.close();
});

test('emails, sign-up states and approval', async () => {
  const store = await mkStore();
  const admin = store.createUser('admin', 'password1', 'admin', 'Ada', { email: 'Ada@Example.com', emailVerified: true });
  assert.equal(admin.email, 'ada@example.com');
  assert.deepEqual(store.adminEmails(), ['ada@example.com']);
  assert.throws(() => store.createUser('ada2', 'password1', 'host', '', { email: 'ADA@example.com' }), /emailExists/);
  assert.throws(() => store.createUser('bad', 'password1', 'host', '', { email: 'nope' }), /badEmail/);

  // Login with the email address works too.
  assert.equal(store.verifyLogin('ada@example.com', 'password1')?.id, admin.id);

  // Self sign-up: pending until the email link is used, then waiting for approval.
  const sam = store.createUser('sam', 'password1', 'host', 'Sam', { email: 'sam@example.com', pending: true, awaitingApproval: true });
  const s1 = store.createSession(sam.id);
  assert.equal(store.userForToken(s1), undefined, 'pending users have no sessions');
  const tok = store.createEmailToken(sam.id, 'verify', 'sam@example.com', 24);
  assert.equal(store.consumeEmailToken(tok, 'reset'), undefined, 'wrong purpose');
  assert.deepEqual(store.consumeEmailToken(tok, 'verify'), { userId: sam.id, email: 'sam@example.com' });
  assert.equal(store.consumeEmailToken(tok, 'verify'), undefined, 'single use');
  store.updateUser(sam.id, { emailVerified: true, pending: false });
  assert.equal(store.userForToken(s1), undefined, 'still awaiting approval');
  store.updateUser(sam.id, { awaitingApproval: false });
  assert.equal(store.userForToken(s1)?.id, sam.id);

  // Changing the address resets verification.
  const changed = store.updateUser(sam.id, { email: 'sam@new.example' });
  assert.equal(changed.emailVerified, false);
  store.close();
});

test('passwordless users, passkeys and SSO identities', async () => {
  const store = await mkStore();
  const u = store.createUser(store.uniqueUsername('Zoë Müller'), null, 'host', 'Zoë');
  assert.equal(u.hasPassword, false);
  assert.equal(store.verifyLogin(u.username, ''), undefined, 'no password = no password login');
  assert.equal(store.uniqueUsername(u.username), `${u.username}2`);

  store.addPasskey({ id: 'cred1', userId: u.id, publicKey: new Uint8Array([1, 2, 3]), counter: 0, transports: ['internal'], name: 'Phone' });
  const pk = store.getPasskey('cred1')!;
  assert.deepEqual([...new Uint8Array(pk.public_key)], [1, 2, 3]);
  store.touchPasskey('cred1', 5);
  assert.equal(store.getPasskey('cred1')!.counter, 5);
  assert.equal(store.listPasskeys(u.id).length, 1);

  store.addIdentity('google', 'sub-1', u.id, 'zoe@example.com');
  assert.equal(store.findIdentity('google', 'sub-1')?.user_id, u.id);
  store.deleteIdentity(u.id, 'google');
  assert.equal(store.findIdentity('google', 'sub-1'), undefined);

  store.setSetting('auth', { requireApproval: true });
  assert.deepEqual(store.getSetting('auth'), { requireApproval: true });
  store.close();
});

test('recovery codes sign in once and are replaced as a set', async () => {
  const store = await mkStore();
  const u = store.createUser('zoe', null, 'host', 'Zoe', { email: 'zoe@example.com' });
  store.createUser('bob', 'secret123', 'host');
  const old = store.createRecoveryCodes(u.id);
  assert.equal(store.recoveryCodesLeft(u.id), 0, 'not saved yet');
  const codes = store.createRecoveryCodes(u.id);
  store.confirmRecoveryCodes(u.id);
  assert.equal(new Set(codes).size, 10);
  for (const c of codes) assert.match(c, /^([2-9A-HJ-NP-Z]{4}-){3}[2-9A-HJ-NP-Z]{4}$/);
  assert.equal(store.recoveryCodesLeft(u.id), 10);

  assert.equal(store.useRecoveryCode('zoe', old[0]), undefined, 'the old set is gone');
  assert.equal(store.useRecoveryCode('bob', codes[0]), undefined, 'only for its own account');
  assert.equal(store.useRecoveryCode('zoe', ''), undefined);
  assert.equal(store.useRecoveryCode(' Zoe ', codes[0].toLowerCase().replaceAll('-', ' '))?.id, u.id);
  assert.equal(store.useRecoveryCode('zoe', codes[0]), undefined, 'works once');
  assert.equal(store.useRecoveryCode('zoe@example.com', codes[1])?.id, u.id);
  assert.equal(store.recoveryCodesLeft(u.id), 8);

  store.updateUser(u.id, { disabled: true });
  assert.equal(store.useRecoveryCode('zoe', codes[2])?.disabled, true);
  assert.equal(store.recoveryCodesLeft(u.id), 8, 'a disabled account keeps its codes');
  store.eraseUser(u.id);
  assert.equal(store.recoveryCodesLeft(u.id), 0);
  store.close();
});

test('question bank: own items, tags, filters', async () => {
  const store = await mkStore();
  const admin = store.createUser('admin', 'secret123', 'admin');
  const ann = store.createUser('ann', 'secret123', 'host');
  const bob = store.createUser('bob', 'secret123', 'host');
  const q = sanitizeQuiz({ questions: [{ type: 'quiz', text: 'Capital of France?', choices: [{ text: 'Paris', correct: true }, { text: 'Rome' }] }] }).questions[0];
  const item = store.addBankItem(ann.id, q, ['#Geo', 'geo', ' Europe ']);
  assert.deepEqual(item.tags, ['geo', 'europe']);
  assert.equal(store.listBank(ann).length, 1);
  assert.equal(store.listBank(bob).length, 0, 'others do not see it');
  assert.equal(store.listBank(admin).length, 1, 'admins see everything');
  assert.equal(store.listBank(ann, { tag: 'europe' }).length, 1);
  assert.equal(store.listBank(ann, { tag: 'asia' }).length, 0);
  assert.equal(store.listBank(ann, { q: 'france' }).length, 1);
  assert.equal(store.bankOwner(item.id), ann.id);
  store.setBankTags(item.id, ['easy']);
  assert.deepEqual(store.listBank(ann)[0].tags, ['easy']);
  store.deleteBankItem(item.id);
  assert.equal(store.listBank(ann).length, 0);
});
