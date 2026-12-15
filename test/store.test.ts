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
