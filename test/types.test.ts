import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, type GameIO } from '../src/server/game.ts';
import { sanitizeQuiz, validateForPlay, toPublicQuestion } from '../src/shared/quiz.ts';
import { evaluate } from '../src/shared/scoring.ts';
import { DEFAULT_OPTIONS, type HostView, type PlayerView } from '../src/shared/types.ts';

const quiz = sanitizeQuiz({
  title: 'New types',
  questions: [
    { type: 'estimate', text: 'Eiffel tower height?', estimate: { answer: 330, margin: 30, unit: 'm' } },
    { type: 'match', text: 'Capitals', choices: [{ text: 'France', match: 'Paris' }, { text: 'Italy', match: 'Rome' }, { text: 'Spain', match: 'Madrid' }] },
    { type: 'groups', text: 'Sort', groups: ['Mammal', 'Reptile'], choices: [{ text: 'Cat', group: 0 }, { text: 'Snake', group: 1 }, { text: 'Dog', group: 0 }] },
    { type: 'oddone', text: 'Odd one?', choices: [{ text: 'Apple' }, { text: 'Pear' }, { text: 'Car', correct: true }] },
    { type: 'audio', text: 'Which animal?', audio: { url: '/uploads/x.mp3' }, choices: [{ text: 'Cow', correct: true }, { text: 'Duck' }] },
  ],
});

test('new question types are valid and sanitised', () => {
  assert.deepEqual(validateForPlay(quiz), []);
  assert.equal(quiz.questions[0].estimate.unit, 'm');
  assert.equal(quiz.questions[1].choices[1].match, 'Rome');
  assert.deepEqual(quiz.questions[2].groups, ['Mammal', 'Reptile']);
  const bad = sanitizeQuiz({ questions: [{ type: 'oddone', text: 'x', choices: [{ text: 'a', correct: true }, { text: 'b', correct: true }, { text: 'c' }] }] });
  assert.ok(validateForPlay(bad).some((p) => p.problem === 'problem.oneOdd'));
  const noClip = sanitizeQuiz({ questions: [{ type: 'audio', text: 'x', audio: { url: 'javascript:alert(1)' }, choices: [{ text: 'a', correct: true }, { text: 'b' }] }] });
  assert.equal(noClip.questions[0].audio, undefined);
  assert.ok(validateForPlay(noClip).some((p) => p.problem === 'problem.needsAudio'));
});

test('estimate: closer guesses score more, outside the margin scores nothing', () => {
  const q = quiz.questions[0];
  const ev = (v: number) => evaluate(q, { kind: 'number', value: v });
  assert.equal(ev(330).quality, 1);
  assert.ok(ev(340).quality > ev(355).quality);
  assert.equal(ev(359).correct, true);
  assert.equal(ev(361).correct, false);
});

test('match and groups use the shuffle and never leak the solution', () => {
  const m = quiz.questions[1];
  const shuffle = [2, 0, 1]; // display -> original
  const pub = toPublicQuestion(m, shuffle);
  assert.deepEqual(pub.choices, ['France', 'Italy', 'Spain']);
  assert.deepEqual(pub.matches, ['Madrid', 'Paris', 'Rome']);
  // France -> Paris (display 1), Italy -> Rome (2), Spain -> Madrid (0)
  assert.equal(evaluate(m, { kind: 'pairs', pairs: [1, 2, 0] }, shuffle).correct, true);
  assert.equal(evaluate(m, { kind: 'pairs', pairs: [0, 2, 1] }, shuffle).correct, false);
  const g = quiz.questions[2];
  const gs = [1, 2, 0]; // Snake, Dog, Cat
  assert.ok(!JSON.stringify(toPublicQuestion(g, gs)).includes('"group"'));
  assert.equal(evaluate(g, { kind: 'groups', groups: [1, 0, 0] }, gs).correct, true);
  assert.equal(evaluate(g, { kind: 'groups', groups: [0, 0, 0] }, gs).correct, false);
});

test('a live game plays the new types end to end', () => {
  let host: HostView | undefined;
  const views = new Map<string, PlayerView>();
  const io: GameIO = { toHost: (v) => (host = v), toPlayer: (id, v) => views.set(id, v), kick: () => {}, finished: () => {} };
  const game = new Game('111111', quiz, { ...DEFAULT_OPTIONS }, io);
  const a = game.join({ name: 'Ann' });
  assert.ok(a.ok);
  game.start();
  game.next(); // getready -> question 0 (estimate)
  assert.equal(game.answer(a.playerId, 0, { kind: 'number', value: 331 }).ok, true);
  assert.equal(host!.phase, 'reveal');
  assert.equal(host!.reveal!.estimate!.closest[0].name, 'Ann');
  assert.ok(views.get(a.playerId)!.score > 900);
  game.next(); // scoreboard
  game.next(); // getready q1
  game.next(); // question q1 (match)
  const pub = views.get(a.playerId)!.question!;
  const pairs = pub.choices.map((_, left) => pub.matches!.indexOf(quiz.questions[1].choices[left].match!));
  assert.equal(game.answer(a.playerId, 1, { kind: 'pairs', pairs }).ok, true);
  assert.equal(views.get(a.playerId)!.result!.correct, true);
  // Bad shapes are refused.
  game.next();
  game.next();
  game.next(); // q2 groups
  assert.equal(game.answer(a.playerId, 2, { kind: 'groups', groups: [5, 0, 0] }).ok, false);
  game.dispose();
});

test('buzzer: first buzz pauses the clock, host judges, wrong players are out', () => {
  const bq = sanitizeQuiz({ questions: [{ type: 'buzzer', text: 'Capital of Peru?', accepted: ['Lima'] }] });
  let host: HostView | undefined;
  const views = new Map<string, PlayerView>();
  const io: GameIO = { toHost: (v) => (host = v), toPlayer: (id, v) => views.set(id, v), kick: () => {}, finished: () => {} };
  const game = new Game('222222', bq, { ...DEFAULT_OPTIONS }, io);
  const a = game.join({ name: 'Ann' });
  const b = game.join({ name: 'Ben' });
  assert.ok(a.ok && b.ok);
  game.start();
  game.next();
  assert.deepEqual(host!.answerKey, ['Lima']);
  assert.equal(views.get(a.playerId)!.buzz!.state, 'open');
  assert.equal(game.buzz(a.playerId, 0).ok, true);
  assert.equal(game.buzz(b.playerId, 0).ok, false, 'only one buzz at a time');
  assert.equal(host!.paused, true);
  assert.equal(views.get(b.playerId)!.buzz!.state, 'other');
  game.judge(false);
  assert.equal(host!.phase, 'question');
  assert.equal(views.get(a.playerId)!.buzz!.state, 'out');
  assert.equal(game.buzz(a.playerId, 0).ok, false, 'wrong players cannot buzz again');
  assert.equal(game.buzz(b.playerId, 0).ok, true);
  game.judge(true);
  assert.equal(host!.phase, 'reveal');
  assert.equal(host!.reveal!.buzzWinner!.name, 'Ben');
  assert.ok(views.get(b.playerId)!.score > 0);
  assert.equal(views.get(a.playerId)!.score, 0);
  game.dispose();
});
