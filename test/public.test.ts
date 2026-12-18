import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../src/server/store.ts';
import { sanitizeQuiz } from '../src/shared/quiz.ts';
import type { Challenge, Report } from '../src/shared/types.ts';

async function mkStore() {
  const store = new Store(mkdtempSync(path.join(tmpdir(), 'bw-pub-')));
  await store.init();
  return store;
}
const report = (id: string, playedAt: string, ownerId: string) =>
  ({ id, kind: 'live', quizId: 'q', quizTitle: 'Q', playedAt, questions: [], players: [], ownerId }) as unknown as Report;

test('a user deleting their account erases their data, not other people’s', async () => {
  const store = await mkStore();
  const admin = store.createUser('admin', 'secret123', 'admin');
  const bob = store.createUser('bob', 'secret456', 'host');
  store.saveQuiz({ ...sanitizeQuiz({ title: 'Bob quiz' }), ownerId: bob.id, shared: false });
  store.saveQuiz({ ...sanitizeQuiz({ title: 'Admin quiz' }), ownerId: admin.id, shared: false });
  store.saveReport(report('r1', new Date().toISOString(), bob.id));
  const token = store.createSession(bob.id);
  store.createApiToken(bob.id, 'mcp');
  store.eraseUser(bob.id);
  assert.equal(store.getUser(bob.id), undefined);
  assert.equal(store.userForToken(token), undefined);
  assert.equal(store.getReport('r1'), undefined);
  assert.deepEqual(store.listQuizzes(admin).map((q) => q.title), ['Admin quiz']);
  assert.throws(() => store.eraseUser(admin.id), /lastAdmin/);
});

test('retention removes old reports and finished challenges only', async () => {
  const store = await mkStore();
  const admin = store.createUser('admin', 'secret123', 'admin');
  const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
  const now = new Date().toISOString();
  store.saveReport(report('old', old, admin.id));
  store.saveReport(report('new', now, admin.id));
  const quiz = sanitizeQuiz({ title: 'Q' });
  const ch = (id: string, createdAt: string, deadline: string) =>
    ({ id, quiz, createdAt, deadline, ownerId: admin.id, players: [] }) as unknown as Challenge;
  store.saveChallenge(ch('done', old, old));
  store.saveChallenge(ch('running', old, new Date(Date.now() + 86_400_000).toISOString()));
  const n = store.purgeOlderThan(new Date(Date.now() - 30 * 86_400_000).toISOString());
  assert.deepEqual(n, { reports: 1, challenges: 1 });
  assert.ok(store.getReport('new'));
  assert.ok(store.getChallenge('running'));
  assert.equal(store.getChallenge('done'), undefined);
});

test('content reports list the quiz and its owner', async () => {
  const store = await mkStore();
  const bob = store.createUser('bob', 'secret456', 'host', 'Bob B');
  const quiz = { ...sanitizeQuiz({ title: 'Spicy quiz' }), ownerId: bob.id, shared: false };
  store.saveQuiz(quiz);
  store.addContentReport({ quizId: quiz.id, source: 'live', reason: 'offensive', details: 'Rude question 3', contact: '' });
  const [r] = store.listContentReports();
  assert.equal(r.quizTitle, 'Spicy quiz');
  assert.equal(r.ownerName, 'Bob B');
  assert.equal(r.reason, 'offensive');
  store.deleteContentReport(r.id);
  assert.equal(store.listContentReports().length, 0);
});

test('uploads count toward their owner and unused files are cleaned up', async () => {
  const { writeFileSync, existsSync, utimesSync } = await import('node:fs');
  const store = await mkStore();
  const bob = store.createUser('bob', 'secret456', 'host');
  const put = (name: string, size: number, oldFile = true) => {
    const full = path.join(store.uploadDir, name);
    writeFileSync(full, Buffer.alloc(size));
    if (oldFile) utimesSync(full, new Date(Date.now() - 2 * 86_400_000), new Date(Date.now() - 2 * 86_400_000));
    store.addUpload(name, bob.id, size);
  };
  put('used.png', 1000);
  put('orphan.png', 2000);
  put('fresh.png', 500, false);
  put('ingame.png', 300);
  store.saveQuiz({ ...sanitizeQuiz({ title: 'Q', questions: [{ type: 'quiz', text: 'x', image: '/uploads/used.png' }] }), ownerId: bob.id, shared: false });
  assert.equal(store.usedBytes(bob.id), 3800);
  assert.deepEqual(store.usageByUser()[bob.id], { bytes: 3800, quizzes: 1 });
  const n = await store.cleanupUploads(['{"image":"/uploads/ingame.png"}']);
  assert.deepEqual(n, { files: 1, bytes: 2000 });
  assert.ok(existsSync(path.join(store.uploadDir, 'used.png')));
  assert.ok(existsSync(path.join(store.uploadDir, 'fresh.png')));
  assert.ok(!existsSync(path.join(store.uploadDir, 'orphan.png')));
  assert.equal(store.usedBytes(bob.id), 1800);
  // Per-user quota override: null = default, 0 = unlimited.
  assert.equal(store.updateUser(bob.id, { quotaMb: 0 }).quotaMb, 0);
  assert.equal(store.updateUser(bob.id, { quotaMb: null }).quotaMb, null);
  assert.equal(store.updateUser(bob.id, { quotaMb: 250 }).quotaMb, 250);
});
