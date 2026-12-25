import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate } from '../src/shared/scoring.js';
import { isChoiceType, newQuestion, toPublicQuestion } from '../src/shared/quiz.js';
import { QUESTION_TYPES } from '../src/shared/types.js';
import { draftSample } from '../src/web/help/draft.js';
import { makeSample } from '../src/web/help/samples.js';
import { HELP } from '../src/web/help/texts.js';

const texts = (await HELP.en()).default.samples;
const t = (key: string) => key;

test('the editor can preview a question of every type before anything is typed', () => {
  for (const type of QUESTION_TYPES) {
    const { q, shuffle, reveal } = draftSample(newQuestion(type), t);
    const shown = toPublicQuestion(q, shuffle);
    assert.ok(shown.text, type);
    assert.ok(shown.choices.every(Boolean), type);
    if (isChoiceType(q)) assert.equal(reveal.counts.length, q.choices.length, type);
    assert.ok(reveal.counts.every(Number.isFinite), type);
  }
});

test("the editor preview shows the presenter's own question", () => {
  for (const type of QUESTION_TYPES) {
    const own = makeSample(type, texts).q;
    const { q, shuffle } = draftSample(own, t);
    assert.equal(q.text, own.text, type);
    assert.deepEqual(q.choices.map((c) => c.text), own.choices.map((c) => c.text), type);
    assert.deepEqual([...shuffle].sort(), q.choices.map((_, i) => i), type);
  }
});

test('the editor preview leaves out empty answers once there are enough, like the game', () => {
  const q = newQuestion('quiz');
  q.choices[0].text = 'Paris';
  assert.equal(draftSample(q, t).q.choices.length, 4);
  q.choices[2].text = 'Rome';
  assert.deepEqual(draftSample(q, t).q.choices.map((c) => c.text), ['Paris', 'Rome']);
});

test('made-up slider guesses and pins fit the question', () => {
  const slider = { ...newQuestion('slider'), slider: { min: 10, max: 20, step: 5, answer: 20, tolerance: 0 } };
  for (const v of draftSample(slider, t).reveal.sliderValues!) assert.ok([10, 15, 20].includes(v), String(v));
  const pin = draftSample({ ...newQuestion('pin'), pinArea: { x: 0.5, y: 0.5, r: 0.1, aspect: 1.6 } }, t);
  assert.ok(pin.reveal.points!.some((p) => p.correct) && pin.reveal.points!.some((p) => !p.correct));
  for (const p of pin.reveal.points!) assert.equal(p.correct, evaluate(pin.q, { kind: 'point', ...p }).correct);
});
