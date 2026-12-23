import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateForPlay } from '../src/shared/quiz.js';
import { evaluate } from '../src/shared/scoring.js';
import { QUESTION_TYPES, type Quiz } from '../src/shared/types.js';
import { addAnswer, makeSample } from '../src/web/help/samples.js';

for (const lang of ['en', 'de'] as const) {
  test(`help examples are playable questions (${lang})`, () => {
    for (const type of QUESTION_TYPES) {
      const { q, shuffle } = makeSample(type, lang);
      assert.equal(q.type, type);
      // The doorbell sound is made in the browser.
      const problems = validateForPlay({ questions: [q] } as Quiz).filter((p) => p.problem !== 'problem.needsAudio');
      assert.deepEqual(problems, [], type);
      assert.deepEqual([...shuffle].sort(), q.choices.map((_, i) => i), type);
    }
  });
}

test("help previews add the visitor's own answer to the results", () => {
  const nps = makeSample('nps', 'en');
  const low = addAnswer(nps.reveal, nps.q, { kind: 'number', value: 0 }, false);
  assert.equal(low.counts[0], nps.reveal.counts[0] + 1);
  assert.equal(low.nps!.detractors, nps.reveal.nps!.detractors + 1);

  const guess = makeSample('estimate', 'en');
  const best = addAnswer(guess.reveal, guess.q, { kind: 'number', value: 330 }, true);
  assert.equal(best.estimate!.closest[0].value, 330);
  assert.equal(best.estimate!.closest.length, 3);

  const order = makeSample('order', 'en');
  // Tap the shuffled items in their correct order.
  const tapped = order.q.choices.map((_, orig) => order.shuffle.indexOf(orig));
  assert.equal(evaluate(order.q, { kind: 'order', order: tapped }, order.shuffle).correct, true);
});
