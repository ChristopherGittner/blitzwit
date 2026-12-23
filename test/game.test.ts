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

function mkGame(q = quiz, opts: Partial<typeof DEFAULT_OPTIONS> = {}) {
  let host: HostView | undefined;
  const players = new Map<string, PlayerView>();
  let report: Report | undefined;
  const io: GameIO = {
    toHost: (v) => (host = v),
    toPlayer: (id, v) => players.set(id, v),
    kick: () => {},
    finished: (r) => (report = r),
  };
  const game = new Game('123456', q, { ...DEFAULT_OPTIONS, ...opts }, io);
  return { game, host: () => host!, player: (id: string) => players.get(id)!, report: () => report };
}

test('text normalisation handles case, accents and ß', () => {
  assert.equal(normalizeText('  MÜNCHEN '), 'munchen');
  assert.equal(normalizeText('Straße'), 'strasse');
  assert.equal(normalizeText('KAPI'), normalizeText('kapı'));
  assert.equal(normalizeText('İstanbul'), 'istanbul');
  assert.equal(normalizeText('Łódź'), 'lodz');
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
  const a = g.game.join({ name: 'Alice' });
  const b = g.game.join({ name: 'Bob' });
  assert.ok(a.ok && b.ok);
  assert.deepEqual(g.game.join({ name: 'alice' }), { ok: false, error: 'error.nameTaken' });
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
  const a = g.game.join({ name: 'Alice' });
  assert.ok(a.ok);
  if (!a.ok) return;
  g.game.setConnected(a.playerId, false);
  const again = g.game.join({ name: 'whatever', token: a.token });
  assert.ok(again.ok && again.playerId === a.playerId);
  g.game.kick(a.playerId);
  assert.equal(g.game.join({ name: 'Alice', token: a.token }).ok, false);
  g.game.dispose();
});

const opinion = sanitizeQuiz({
  title: 'O',
  questions: [
    { type: 'slide', text: 'Hi' },
    { type: 'pin', text: 'P', image: '/x.png', pinArea: { x: 0.5, y: 0.5, r: 0.1 } },
    { type: 'nps', text: 'N' },
    { type: 'wordcloud', text: 'W' },
    { type: 'brainstorm', text: 'B', maxIdeas: 2 },
  ],
});

test('new question types, brainstorm voting and teams', () => {
  const g = mkGame(opinion, { teamMode: true, teamCount: 2 });
  const a = g.game.join({ name: 'Ann', team: 0 });
  const b = g.game.join({ name: 'Bea' });
  const c = g.game.join({ name: 'Cid' });
  assert.ok(a.ok && b.ok && c.ok);
  if (!a.ok || !b.ok || !c.ok) return;
  assert.equal(g.game.join({ name: 'shithead' }).ok, false, 'word filter on names');
  assert.deepEqual(g.host().players.map((p) => p.team), [0, 1, 0]);

  g.game.start();
  assert.equal(g.host().phase, 'question', 'slides skip get-ready');
  assert.equal(g.game.answer(a.playerId, 0, { kind: 'choice', indices: [0] }).ok, false);
  g.game.next(); // slide -> next question get ready
  assert.equal(g.host().phase, 'getready');
  g.game.next();
  // pin: inside, edge-outside, miss
  g.game.answer(a.playerId, 1, { kind: 'point', x: 0.52, y: 0.5 });
  g.game.answer(b.playerId, 1, { kind: 'point', x: 0.7, y: 0.5 });
  g.game.answer(c.playerId, 1, { kind: 'point', x: 0.45, y: 0.55 });
  assert.equal(g.host().phase, 'reveal');
  assert.equal(g.host().reveal?.points?.filter((p) => p.correct).length, 2);
  const teams = g.host().teams!;
  assert.equal(teams[0].team, 0, 'team 0 (two correct) leads');
  g.game.next(); // scoreboard
  g.game.next(); // getready nps
  g.game.next();
  g.game.answer(a.playerId, 2, { kind: 'number', value: 10 });
  g.game.answer(b.playerId, 2, { kind: 'number', value: 3 });
  g.game.answer(c.playerId, 2, { kind: 'number', value: 9 });
  assert.equal(g.host().reveal?.nps?.score, 33);
  const scoreBefore = g.player(a.playerId).score;
  g.game.next(); // opinion: straight to next get-ready, no scoreboard
  assert.equal(g.host().phase, 'getready');
  assert.equal(g.player(a.playerId).score, scoreBefore);
  g.game.next();
  g.game.answer(a.playerId, 3, { kind: 'text', value: 'Sun cream' });
  g.game.answer(b.playerId, 3, { kind: 'text', value: 'sun  CREAM' });
  g.game.answer(c.playerId, 3, { kind: 'text', value: 'Book' });
  assert.deepEqual(g.host().reveal?.words?.[0], { text: 'Sun cream', count: 2 });
  g.game.next();
  g.game.next();
  g.game.answer(a.playerId, 4, { kind: 'ideas', values: ['Karaoke', 'Bowling'] });
  g.game.answer(b.playerId, 4, { kind: 'ideas', values: ['karaoke'] });
  g.game.answer(c.playerId, 4, { kind: 'ideas', values: ['Escape room'] });
  assert.equal(g.host().reveal?.ideas?.length, 3, 'duplicates merged');
  g.game.next(); // start vote
  assert.equal(g.host().phase, 'vote');
  const ideasForC = g.player(c.playerId).voteIdeas!;
  assert.ok(!ideasForC.some((i) => i.text === 'Escape room'), 'own idea hidden');
  const karaoke = ideasForC.find((i) => i.text === 'Karaoke')!.id;
  assert.equal(g.game.vote(a.playerId, [karaoke]).ok, false, 'cannot vote own idea');
  const escape = g.player(a.playerId).voteIdeas!.find((i) => i.text === 'Escape room')!.id;
  g.game.vote(a.playerId, [escape]);
  g.game.vote(b.playerId, [escape]);
  g.game.vote(c.playerId, [karaoke]);
  assert.equal(g.host().phase, 'reveal');
  assert.deepEqual(g.host().reveal?.ideas?.[0], { id: escape, text: 'Escape room', votes: 2 });
  g.game.next(); // last question -> podium
  assert.equal(g.host().phase, 'podium');
  assert.ok(g.report()?.teams);
  g.game.dispose();
});
