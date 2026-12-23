import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newQuestion, sanitizeQuiz } from '../src/shared/quiz';
import { packBundle, packQuiz, quizFileName, splitBundle, unpackQuiz } from '../src/web/quizfile';

const PNG = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0])]);
const NAME = 'abcdefghij0123456789.png';

test('a bundle keeps every quiz with its pictures, also when titles are the same', async () => {
  const quiz = (title: string) => sanitizeQuiz({ title, questions: [{ ...newQuestion('quiz'), image: `/local/${NAME}` }] });
  const quizzes = [quiz('Lakes'), quiz('lakes'), quiz('Rivers')];
  const files = await Promise.all(quizzes.map(async (q) => ({ name: quizFileName(q.title), data: await packQuiz(q, new Map([[NAME, PNG]])) })));
  const parts = await splitBundle(new File([await packBundle(files)], 'all.zip'));
  assert.deepEqual(parts.map((p) => p.name).sort(), ['Lakes.blitzwit', 'Rivers.blitzwit', 'lakes (2).blitzwit']);
  const back = await Promise.all(parts.map(unpackQuiz));
  assert.deepEqual(new Set(back.map((b) => b.quiz.id)), new Set(quizzes.map((q) => q.id)));
  for (const b of back) {
    assert.ok(b.media.has(NAME));
    assert.equal(b.quiz.questions[0].image, `/local/${NAME}`);
  }
});

test('a single quiz file or an old JSON export is passed on as it is', async () => {
  const single = new File([await packQuiz(sanitizeQuiz({ title: 'One' }), new Map())], 'One.blitzwit');
  assert.deepEqual(await splitBundle(single), [single]);
  const json = new File(['{"questions":[]}'], 'old.json');
  assert.deepEqual(await splitBundle(json), [json]);
});
