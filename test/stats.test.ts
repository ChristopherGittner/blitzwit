import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Stats } from '../src/server/stats.ts';
import { sanitizeQuiz } from '../src/shared/quiz.ts';
import { DEFAULT_OPTIONS } from '../src/shared/types.ts';

const setup = (on = true) => {
  const db = new DatabaseSync(':memory:');
  const clock = { now: Date.parse('2026-12-25T23:59:00Z') };
  return { db, clock, stats: new Stats(db, on, () => clock.now) };
};
const { questions } = sanitizeQuiz({ title: 'Secret title', questions: [{ type: 'quiz', text: 'Secret question' }, { type: 'poll', text: 'Two' }] });
const game = (players: number, withAccount = true) => ({ questions, theme: 'forest' as const, options: DEFAULT_OPTIONS, players, withAccount });

test('games are added up per day, and small counts of people are hidden', () => {
  const { stats, clock } = setup();
  stats.gameStarted(game(3));
  stats.gameFinished(120_000);
  clock.now += 120_000; // past midnight
  stats.gameStarted({ ...game(6, false), options: { ...DEFAULT_OPTIONS, teamMode: true } });
  const r = stats.totals(7);
  assert.equal(r.from, '2026-12-20');
  assert.equal(r.perBucket.length, 7);
  assert.deepEqual(r.perBucket.slice(-3), [
    { bucket: '2026-12-24', games: 0, players: 0 },
    { bucket: '2026-12-25', games: 1, players: 'few' },
    { bucket: '2026-12-26', games: 1, players: 6 },
  ]);
  assert.equal(r.counts.players, 9);
  assert.equal(r.playersPerGame, 4.5);
  assert.equal(r.gameSeconds, 120);
  assert.equal(r.counts['type.quiz'], 2);
  assert.equal(r.counts['theme.forest'], 2);
  assert.equal(r.counts['mode.classic'], 1);
  assert.equal(r.counts['mode.team'], 1);
  assert.equal(r.counts['host.account'], 1);
  assert.equal(r.counts['host.open'], 1);
  stats.close();
});

test('averages do not give away a hidden number of players', () => {
  const { stats } = setup();
  stats.gameStarted(game(3));
  stats.add('lang.tr');
  const r = stats.totals(30);
  assert.equal(r.counts.players, 'few');
  assert.equal(r.counts['lang.tr'], 'few');
  assert.equal(r.playersPerGame, null);
  stats.close();
});

test('the peak is the highest value, also across saves', () => {
  const { stats } = setup();
  for (const n of [2, 5]) stats.peak('games.peak', n);
  stats.flush();
  stats.peak('games.peak', 3);
  assert.equal(stats.totals(7).counts['games.peak'], 5);
  stats.close();
});

test('a year is shown in calendar months', () => {
  const { stats, clock } = setup();
  clock.now = Date.parse('2026-01-01T10:00:00Z');
  stats.gameStarted(game(5));
  clock.now = Date.parse('2026-12-31T10:00:00Z');
  const r = stats.totals(365);
  assert.equal(r.perBucket.length, 12);
  assert.deepEqual(r.perBucket[0], { bucket: '2026-01', games: 1, players: 5 });
  assert.equal(r.perBucket[11].bucket, '2026-12');
  stats.close();
});

test('nothing is counted while it is off, and old numbers stay', () => {
  const { stats } = setup();
  stats.gameStarted(game(5));
  stats.setEnabled(false);
  stats.gameStarted(game(5));
  stats.peak('games.peak', 9);
  const r = stats.totals(7);
  assert.equal(r.enabled, false);
  assert.equal(r.counts['games.started'], 1);
  assert.equal(r.counts['games.peak'], undefined);
  stats.close();
});

test('only days, fixed words and numbers are stored', () => {
  const { db, stats } = setup();
  stats.gameStarted(game(5));
  stats.challengeCreated(questions, 'forest');
  stats.flush();
  const rows = db.prepare('SELECT * FROM stats').all() as { day: string; key: string; n: number }[];
  assert.ok(rows.length > 5);
  for (const r of rows) {
    assert.deepEqual(Object.keys(r), ['day', 'key', 'n']);
    assert.match(r.day, /^\d{4}-\d\d-\d\d$/);
    assert.match(r.key, /^[a-z]+(\.[a-z]+)?$/);
  }
  stats.close();
});
