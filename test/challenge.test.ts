import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Challenges } from '../src/server/challenge.ts';
import { Store } from '../src/server/store.ts';
import { sanitizeQuiz } from '../src/shared/quiz.ts';

test('self-paced challenge flow', async () => {
  const store = new Store(mkdtempSync(path.join(tmpdir(), 'bw-')));
  await store.init();
  const ch = new Challenges(store);
  const admin = store.createUser('admin', 'password1', 'admin');
  const other = store.createUser('other', 'password2', 'host');
  const quiz = sanitizeQuiz({
    title: 'C',
    questions: [
      { type: 'quiz', text: 'Q1', choices: [{ text: 'a', correct: true }, { text: 'b' }] },
      { type: 'slide', text: 'S' },
      { type: 'typeanswer', text: 'Q2', accepted: ['x'] },
    ],
  });
  const c = await ch.create(quiz, new Date(Date.now() + 3600_000), {}, admin.id);
  const { token } = await ch.join(c.id, 'Pia', undefined);
  await assert.rejects(ch.join(c.id, 'pia', undefined), /nameTaken/);
  let step = await ch.step(c.id, token);
  assert.equal(step.index, 0);
  assert.equal(JSON.stringify(step).includes('"correct"'), false, 'no answers leaked');
  const fb = await ch.answer(c.id, token, 0, { kind: 'choice', indices: [0] });
  assert.ok(fb.correct && fb.points > 900);
  await assert.rejects(ch.answer(c.id, token, 0, { kind: 'choice', indices: [0] }), /tooLate/);
  step = await ch.step(c.id, token);
  assert.equal(step.question?.type, 'slide');
  await ch.answer(c.id, token, 1, null);
  await ch.step(c.id, token);
  const fb2 = await ch.answer(c.id, token, 2, { kind: 'text', value: 'y' });
  assert.equal(fb2.correct, false);
  assert.equal(fb2.solution, 'x');
  step = await ch.step(c.id, token);
  assert.ok(step.done);
  assert.equal(step.rank, 1);
  const report = await store.getReport(c.id);
  assert.equal(report?.kind, 'challenge');
  assert.equal(report?.players[0].answers[0].correct, true);
  await assert.rejects(ch.close(c.id, other), /forbidden|notFound/);
  assert.equal((await ch.list(other)).length, 0);
  await ch.close(c.id, admin);
  await assert.rejects(ch.join(c.id, 'Late', undefined), /challengeClosed/);
  store.close();
});
