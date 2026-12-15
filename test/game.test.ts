import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, type GameIO } from '../src/server/game.ts';
import { sanitizeQuiz, validateForPlay } from '../src/shared/quiz.ts';
import { evaluate, normalizeText, pointsFor } from '../src/shared/scoring.ts';
import { DEFAULT_OPTIONS, type HostView, type PlayerView, type Report } from '../src/shared/types.ts';

const quiz = sanitizeQuiz({
  title: 'T',
  questions: [
    { type: 'quiz', text: 'Q1', timeLimit: 20, choices: [{ text: 'a', correct: true }, { text: 'b' }] },
    { type: 'typeanswer', text: 'Q2', timeLimit: 20, accepted: ['München'] },
    { type: 'order', text: 'Q3', timeLimit: 20, choices: [{ text: '1' }, { text: '2' }, { text: '3' }] },
    { type: 'poll', text: 'Q4', timeLimit: 20, choices: [{ text: 'x' }, { text: 'y' }] },
  ],
});

function mkGame() {
  let host: HostView | undefined;
  const players = new Map<string, PlayerView>();
  let report: Report | undefined;
  const io: GameIO = {
    toHost: (v) => (host = v),
    toPlayer: (id, v) => players.set(id, v),
    kick: () => {},
    finished: (r) => (report = r),
  };
  const game = new Game('123456', quiz, { ...DEFAULT_OPTIONS }, io);
  return { game, host: () => host!, player: (id: string) => players.get(id)!, report: () => report };
}

test('text normalisation handles case, accents and ß', () => {
  assert.equal(normalizeText('  MÜNCHEN '), 'munchen');
  assert.equal(normalizeText('Straße'), 'strasse');
});

test('quiz validation finds problems', () => {
  assert.deepEqual(validateForPlay(quiz), []);
  const bad = sanitizeQuiz({ questions: [{ type: 'quiz', text: 'x', choices: [{ text: 'a' }] }] });
  assert.ok(validateForPlay(bad).length > 0);
});

test('faster answers score more, streak adds bonus', () => {
  const q = quiz.questions[0];
  const ev = evaluate(q, { kind: 'choice', indices: [0] });
  assert.equal(pointsFor(q, ev, 0, 1, true), 1000);
  assert.equal(pointsFor(q, ev, 20000, 1, true), 500);
  assert.equal(pointsFor(q, ev, 0, 3, true), 1200);
  assert.equal(pointsFor(q, ev, 0, 3, false), 1000);
});

test('slider closeness', () => {
  const q = sanitizeQuiz({ questions: [{ type: 'slider', text: 's', slider: { min: 0, max: 100, answer: 50, tolerance: 10 } }] }).questions[0];
  assert.equal(evaluate(q, { kind: 'number', value: 50 }).quality, 1);
  assert.equal(evaluate(q, { kind: 'number', value: 60 }).quality, 0.5);
  assert.equal(evaluate(q, { kind: 'number', value: 61 }).correct, false);
});

test('full game flow', async () => {
  const g = mkGame();
  const a = g.game.join('Alice');
  const b = g.game.join('Bob');
  assert.ok(a.ok && b.ok);
  assert.deepEqual(g.game.join('alice'), { ok: false, error: 'error.nameTaken' });
  assert.equal(g.host().players.length, 2);
  if (!a.ok || !b.ok) return;

  g.game.start();
  assert.equal(g.host().phase, 'getready');
  g.game.next(); // skip the get-ready delay
  assert.equal(g.host().phase, 'question');
  // Players never see correct answers.
  assert.equal(JSON.stringify(g.player(a.playerId)).includes('correct":true'), false);

  assert.ok(g.game.answer(a.playerId, 0, { kind: 'choice', indices: [0] }).ok);
  assert.equal(g.game.answer(a.playerId, 0, { kind: 'choice', indices: [0] }).ok, false);
  assert.equal(g.player(a.playerId).score, 0, 'score hidden until reveal');
  g.game.answer(b.playerId, 0, { kind: 'choice', indices: [1] });
  assert.equal(g.host().phase, 'reveal', 'all answered closes the question');
  assert.deepEqual(g.host().reveal?.counts, [1, 1]);
  assert.ok(g.player(a.playerId).result?.correct);
  assert.ok(g.player(a.playerId).score > 900);
  assert.equal(g.player(b.playerId).result?.correct, false);

  g.game.next(); // scoreboard
  assert.equal(g.host().phase, 'scoreboard');
  g.game.next(); // getready Q2
  g.game.next(); // question
  g.game.answer(a.playerId, 1, { kind: 'text', value: 'munchen' });
  g.game.answer(b.playerId, 1, { kind: 'text', value: 'Berlin' });
  assert.equal(g.player(a.playerId).result?.streak, 2);

  g.game.next();
  g.game.next();
  g.game.next();
  // Order: send the inverse of the shuffle so the answer is correct.
  const shown = g.player(a.playerId).question!.choices;
  const correctOrder = ['1', '2', '3'].map((t) => shown.indexOf(t));
  g.game.answer(a.playerId, 2, { kind: 'order', order: correctOrder });
  g.game.answer(b.playerId, 2, { kind: 'order', order: [0, 1, 2].filter(() => true) });
  assert.ok(g.player(a.playerId).result?.correct);

  g.game.next();
  g.game.next();
  g.game.next();
  g.game.answer(a.playerId, 3, { kind: 'choice', indices: [0] });
  g.game.answer(b.playerId, 3, { kind: 'choice', indices: [0] });
  assert.equal(g.player(a.playerId).result?.neutral, true);
  g.game.next(); // last question: to podium
  assert.equal(g.host().phase, 'podium');
  const r = g.report();
  assert.ok(r);
  assert.equal(r.players[0].name, 'Alice');
  assert.equal(r.players[0].answers[1].answer, 'munchen');
  g.game.dispose();
});

test('reconnect with token keeps score, kicked players cannot rejoin', () => {
  const g = mkGame();
  const a = g.game.join('Alice');
  assert.ok(a.ok);
  if (!a.ok) return;
  g.game.setConnected(a.playerId, false);
  const again = g.game.join('whatever', a.token);
  assert.ok(again.ok && again.playerId === a.playerId);
  g.game.kick(a.playerId);
  assert.equal(g.game.join('Alice', a.token).ok, false);
  g.game.dispose();
});
