import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { BOT_COUNT, botAnswer, Bots } from '../src/server/bots.ts';
import { Game, validAnswerShape } from '../src/server/game.ts';
import { socketSchemas } from '../src/server/schemas.ts';
import { LANGS } from '../src/shared/langs.ts';
import { evaluate } from '../src/shared/scoring.ts';
import { DEFAULT_OPTIONS, isScored, QUESTION_TYPES, type GameOptions, type HostView, type Quiz, type Report } from '../src/shared/types.ts';
import { makeSample } from '../src/web/help/samples.ts';
import { HELP } from '../src/web/help/texts.ts';

const samples = (await HELP.en()).default.samples;

test('bots send valid answers to every question type, right when they should be', () => {
  for (const type of QUESTION_TYPES.filter((x) => x !== 'slide' && x !== 'buzzer')) {
    const { q, shuffle } = makeSample(type, samples);
    for (let i = 0; i < 100; i++) {
      const lang = LANGS[i % LANGS.length];
      const good = botAnswer(q, shuffle, true, lang);
      assert.ok(validAnswerShape(q, good), `${type}: ${JSON.stringify(good)}`);
      const bad = botAnswer(q, shuffle, false, lang);
      assert.ok(validAnswerShape(q, bad), `${type}: ${JSON.stringify(bad)}`);
      if (!isScored(type)) continue;
      // Tiles are sent as displayed; the game maps them back.
      const original = good.kind === 'choice' ? { ...good, indices: good.indices.map((d) => shuffle[d]) } : good;
      assert.ok(evaluate(q, original, shuffle).correct, `${type}: ${JSON.stringify(good)}`);
    }
  }
});

function testGame(types: typeof QUESTION_TYPES, options: Partial<GameOptions> = {}) {
  const quiz = { id: 'q', title: 'T', theme: 'lagoon', questions: types.map((x) => makeSample(x, samples).q) } as Quiz;
  let bots: Bots | undefined;
  const reports: Report[] = [];
  let view!: HostView;
  const io = { toHost: (v: HostView) => { view = v; bots?.update(v); }, toPlayer: () => {}, kick: () => {}, finished: (r: Report) => { reports.push(r); } };
  const game = new Game('123456', quiz, { ...DEFAULT_OPTIONS, ...options }, io, true);
  bots = new Bots(game, 'en');
  return { game, bots, reports, view: () => view };
}

test('bots play a whole game with every question type', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { game, reports, view } = testGame(QUESTION_TYPES, { teamMode: true, powerUps: true });
    mock.timers.tick(5000);
    assert.equal(view().players.length, BOT_COUNT);
    game.start();
    let voted = false;
    for (let i = 0; i < 200 && game.phase !== 'podium'; i++) {
      const type = view().question?.type;
      if (game.phase === 'question' && type === 'buzzer') {
        for (let s = 0; s < 9 && !view().buzz; s++) mock.timers.tick(1000);
        assert.ok(view().buzz, 'a bot buzzes');
        game.judge(false);
        for (let s = 0; s < 9 && !view().buzz; s++) mock.timers.tick(1000);
        assert.ok(view().buzz, 'the next bot tries after a wrong answer');
        game.judge(true);
      } else if (game.phase === 'question' && type !== 'slide') {
        for (let s = 0; s < 14 && game.phase === 'question'; s++) mock.timers.tick(1000);
        assert.equal(game.phase, 'reveal', `${type}: everyone answered`);
        assert.equal(view().reveal!.answeredCount, BOT_COUNT, type);
      } else if (game.phase === 'vote') {
        for (let s = 0; s < 9 && game.phase === 'vote'; s++) mock.timers.tick(1000);
        assert.ok(view().reveal!.ideas!.some((x) => x.votes > 0));
        voted = true;
      } else game.next();
    }
    assert.equal(game.phase, 'podium');
    assert.ok(voted);
    assert.ok(view().leaderboard[0].score > 0);
    assert.deepEqual(reports, [], 'test games leave no report');
    assert.equal(view().reportId, undefined);
  } finally {
    mock.timers.reset();
  }
});

test('all bots are in when the host starts early, and the game waits for people', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { game, bots, view } = testGame(['truefalse']);
    const me = game.join({ name: 'Me' });
    assert.ok(me.ok);
    game.start();
    assert.equal(view().players.length, BOT_COUNT + 1);
    game.next();
    // Until just before the time is up.
    mock.timers.tick(game.questions[0].timeLimit * 1000 - 100);
    assert.equal(game.phase, 'question');
    assert.equal(view().answeredCount, BOT_COUNT);
    game.answer(me.playerId, 0, { kind: 'choice', indices: [0] });
    assert.equal(game.phase, 'reveal');
    bots.stop();
  } finally {
    mock.timers.reset();
  }
});

test('votes from a phone pass the payload check', () => {
  assert.ok(socketSchemas.playerVote.safeParse({ ids: [0, 2] }).success);
});
