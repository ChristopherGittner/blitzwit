import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, type GameIO } from '../src/server/game.ts';
import { sanitizeQuiz } from '../src/shared/quiz.ts';
import { DEFAULT_OPTIONS, type GameOptions, type HostView, type PlayerView } from '../src/shared/types.ts';

const qz = sanitizeQuiz({
  questions: [1, 2, 3, 4].map((n) => ({
    type: 'quiz',
    text: `Q${n}`,
    choices: [{ text: 'right', correct: true }, { text: 'w1' }, { text: 'w2' }, { text: 'w3' }],
  })),
});

function setup(opts: Partial<GameOptions>, names: string[]) {
  let host: HostView | undefined;
  const views = new Map<string, PlayerView>();
  const io: GameIO = { toHost: (v) => (host = v), toPlayer: (id, v) => views.set(id, v), kick: () => {}, finished: () => {} };
  const game = new Game('333333', qz, { ...DEFAULT_OPTIONS, ...opts }, io);
  const ids = names.map((name) => {
    const r = game.join({ name });
    assert.ok(r.ok);
    return r.playerId;
  });
  return { game, ids, host: () => host!, view: (id: string) => views.get(id)! };
}

const rightIdx = (v: PlayerView) => v.question!.choices.indexOf('right');
const wrongIdx = (v: PlayerView) => v.question!.choices.findIndex((c) => c !== 'right');

test('power-ups: 50/50 hides wrong answers only, double doubles, each once', () => {
  const { game, ids, view } = setup({ powerUps: true }, ['Ann', 'Ben']);
  const [a, b] = ids;
  game.start();
  game.next();
  assert.equal(game.usePower(a, 'fifty').ok, true);
  const hidden = view(a).active!.hidden!;
  assert.equal(hidden.length, 2);
  assert.ok(!hidden.includes(rightIdx(view(a))));
  assert.equal(game.usePower(a, 'fifty').ok, false, 'only once');
  assert.equal(game.usePower(a, 'double').ok, true);
  assert.equal(game.usePower(b, 'freeze').ok, true);
  game.answer(a, 0, { kind: 'choice', indices: [rightIdx(view(a))] });
  game.answer(b, 0, { kind: 'choice', indices: [rightIdx(view(b))] });
  assert.ok(view(a).result!.points >= 1800, 'double points');
  assert.ok(view(b).result!.points < 1100);
  assert.deepEqual(view(a).powerUps, { double: false, fifty: false, freeze: true });
  game.dispose();
});

test('power-ups are off unless the host enables them', () => {
  const { game, ids } = setup({}, ['Ann']);
  game.start();
  game.next();
  assert.equal(game.usePower(ids[0], 'double').ok, false);
  game.dispose();
});

test('battle royale: misses are knocked out until one is left, then the podium', () => {
  const { game, ids, view, host } = setup({ battleRoyale: true }, ['Ann', 'Ben', 'Cid']);
  const [a, b, c] = ids;
  game.start();
  game.next();
  game.answer(a, 0, { kind: 'choice', indices: [rightIdx(view(a))] });
  game.answer(b, 0, { kind: 'choice', indices: [rightIdx(view(b))] });
  game.answer(c, 0, { kind: 'choice', indices: [wrongIdx(view(c))] });
  assert.deepEqual(host().reveal!.knockedOut, ['Cid']);
  assert.equal(host().alive, 2);
  assert.equal(view(c).out, true);
  game.next(); // scoreboard
  game.next(); // getready
  game.next(); // question 2
  assert.equal(game.answer(c, 1, { kind: 'choice', indices: [0] }).ok, false, 'knocked-out players cannot answer');
  // Everyone still in misses: nobody is knocked out.
  game.answer(a, 1, { kind: 'choice', indices: [wrongIdx(view(a))] });
  game.answer(b, 1, { kind: 'choice', indices: [wrongIdx(view(b))] });
  assert.equal(host().reveal!.knockedOut, undefined);
  game.next();
  game.next();
  game.next(); // question 3
  game.answer(a, 2, { kind: 'choice', indices: [rightIdx(view(a))] });
  game.answer(b, 2, { kind: 'choice', indices: [wrongIdx(view(b))] });
  assert.equal(host().alive, 1);
  game.next(); // one left: straight to the podium
  assert.equal(host().phase, 'podium');
  assert.equal(host().leaderboard[0].name, 'Ann');
  assert.equal(host().leaderboard[1].name, 'Ben', 'lasted longer than Cid');
  assert.ok(host().badges!.some((x) => x.badge === 'survivor' && x.name === 'Ann'));
  assert.deepEqual(view(a).badges?.includes('survivor'), true);
  game.dispose();
});

test('badges: on fire needs a streak of three', () => {
  const { game, ids, view, host } = setup({}, ['Ann', 'Ben']);
  const [a, b] = ids;
  game.start();
  for (let i = 0; i < 4; i++) {
    game.next();
    game.answer(a, i, { kind: 'choice', indices: [rightIdx(view(a))] });
    game.answer(b, i, { kind: 'choice', indices: [i % 2 ? rightIdx(view(b)) : wrongIdx(view(b))] });
    game.next(); // scoreboard or podium
    if (host().phase === 'scoreboard') game.next();
  }
  assert.equal(host().phase, 'podium');
  const badges = host().badges!;
  assert.ok(badges.some((x) => x.badge === 'onfire' && x.name === 'Ann'));
  assert.ok(badges.some((x) => x.badge === 'sharpshooter' && x.name === 'Ann'));
  game.dispose();
});
