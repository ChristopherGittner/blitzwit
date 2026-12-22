import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Challenges } from '../src/server/challenge.ts';
import { hashKey, OpenFiles } from '../src/server/open.ts';
import { Store } from '../src/server/store.ts';
import { mediaUrls, quizAsText } from '../src/shared/media.ts';
import { sanitizeQuiz } from '../src/shared/quiz.ts';
import { DEFAULT_OPEN_HOSTING } from '../src/shared/types.ts';
import { packBank, packQuiz, quizFileName, unpackBank, unpackQuiz } from '../src/web/quizfile.ts';
import { zipSync, strToU8 } from 'fflate';

const NAME = 'abcdefgh12.png';
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]);
const quiz = (image = `/local/${NAME}`) =>
  sanitizeQuiz({ title: 'Local', questions: [{ type: 'quiz', text: 'Hi?', image, choices: [{ text: 'a', correct: true }, { text: 'b' }] }] });
const mk = async (over = {}) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'bw-open-'));
  const files = new OpenFiles(dir, () => ({ ...DEFAULT_OPEN_HOSTING, enabled: true, ...over }));
  await files.init([]);
  return { dir, files };
};

test('temporary copy: upload, claim once, delete', async () => {
  const { dir, files } = await mk();
  const { id, secret } = await files.prepare(quiz(), [{ name: NAME, size: png.length }]);
  assert.throws(() => files.claimGame(id, secret), /badRequest/); // file still missing
  assert.equal(files.expects(id, 'wrong-secret-wrong-secret', NAME), false);
  await assert.rejects(files.put(id, 'wrong-secret-wrong-secret', NAME, png), /notFound/);
  await assert.rejects(files.put(id, secret, NAME, Buffer.alloc(png.length)), /badMedia/); // not a PNG
  await files.put(id, secret, NAME, png);
  assert.equal(files.usedBytes(), png.length);
  assert.deepEqual(mediaUrls(files.claimGame(id, secret)), [`/live/${id}/${NAME}`]);
  assert.throws(() => files.claimGame(id, secret), /notFound/);
  await files.dropStalled(Date.now() + 86_400_000); // a running game is never "stalled"
  assert.ok(existsSync(path.join(dir, 'live', id, NAME)));
  await files.drop(id);
  assert.ok(!existsSync(path.join(dir, 'live', id)));
  assert.equal(files.usedBytes(), 0);
});

test('temporary copy: limits, undeclared files and stalled uploads', async () => {
  const { dir, files } = await mk({ gameMb: 1 });
  await assert.rejects(files.prepare(quiz(), []), /badRequest/);
  await assert.rejects(files.prepare(quiz(), [{ name: NAME, size: 2 * 1024 * 1024 }]), /gameTooLarge/);
  const { id } = await files.prepare(quiz(), [{ name: NAME, size: 10 }]);
  await files.dropStalled(Date.now() + 86_400_000);
  assert.ok(!existsSync(path.join(dir, 'live', id)));
});

test('a restart keeps challenge files and removes everything else', async () => {
  const { dir } = await mk();
  for (const d of ['live/game1', 'live-challenges/keep', 'live-challenges/orphan']) {
    mkdirSync(path.join(dir, d), { recursive: true });
    writeFileSync(path.join(dir, d, NAME), png);
  }
  const files = new OpenFiles(dir, () => DEFAULT_OPEN_HOSTING);
  await files.init(['keep']);
  assert.equal(files.usedBytes(), png.length);
  assert.ok(existsSync(path.join(dir, 'live-challenges/keep', NAME)));
  assert.ok(!existsSync(path.join(dir, 'live-challenges/orphan')) && !existsSync(path.join(dir, 'live/game1')));
});

test('challenges without an account need their key and leave no report on the server', async () => {
  const store = new Store(mkdtempSync(path.join(tmpdir(), 'bw-openc-')));
  await store.init();
  const admin = store.createUser('admin', 'secret123', 'admin');
  const ch = new Challenges(store);
  const c = await ch.create(quiz(''), new Date(Date.now() + 1e6), {}, undefined, { keyHash: hashKey('k'.repeat(32)), media: 'm1' });
  await ch.join(c.id, 'Ann', '');
  assert.equal(store.listReports(admin).length, 0);
  assert.equal((await ch.list(admin)).length, 0);
  assert.equal(await ch.openStatus(c.id, 'wrong'), undefined);
  assert.equal((await ch.openStatus(c.id, 'k'.repeat(32)))?.playerCount, 1);
  assert.equal((await ch.openReport(c.id, 'k'.repeat(32))).players[0].name, 'Ann');
  await assert.rejects(ch.openRemove(c.id, 'wrong'), /notFound/);
  assert.equal(store.listOpenChallenges().length, 1);
  await ch.openRemove(c.id, 'k'.repeat(32));
  assert.equal(store.listOpenChallenges().length, 0);
});

test('a quiz file keeps the quiz, its id and its pictures', async () => {
  const q = quiz();
  const file = await packQuiz(q, new Map([[NAME, new Blob([png])]]));
  const back = await unpackQuiz(file);
  // JSON drops undefined fields, so compare the JSON form.
  assert.deepEqual(JSON.parse(JSON.stringify(back.quiz)), JSON.parse(JSON.stringify(q)));
  assert.deepEqual(Buffer.from(await back.media.get(NAME)!.arrayBuffer()), png);
  const item = { id: 'bankitem1', question: q.questions[0], tags: ['x'], createdAt: q.createdAt };
  const [b] = await unpackBank(await packBank([item], new Map([[NAME, new Blob([png])]])));
  assert.equal(b.item.question.image, `/local/${NAME}`);
  assert.equal(b.media.size, 1);
});

test('quiz files: old JSON exports work, foreign and disguised content does not', async () => {
  const old = await unpackQuiz(new Blob([JSON.stringify(quiz('https://example.com/a.png'))]));
  assert.equal(old.quiz.questions[0].image, 'https://example.com/a.png');
  await assert.rejects(unpackQuiz(new Blob(['{"a":1}'])), /importFailed/);
  await assert.rejects(unpackQuiz(new Blob([zipSync({ 'x.txt': strToU8('x') })])), /importFailed/);
  const evil = zipSync({ 'quiz.json': strToU8(JSON.stringify({ quiz: quiz() })), [`media/${NAME}`]: strToU8('<svg onload=alert(1)>'), 'media/../../x.png': png });
  assert.equal((await unpackQuiz(new Blob([evil]))).media.size, 0);
  assert.equal(quizFileName('What? A/B: "1"'), 'What A B 1.blitzwit');
  assert.equal(quizFileName('CON'), 'quiz CON.blitzwit');
  assert.match(quizAsText(quiz()), /1\. Hi\? \[a \| b\]/);
});
