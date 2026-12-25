import type { DatabaseSync } from 'node:sqlite';
import { STATS_FEW, type Count, type GameOptions, type Question, type StatsRange, type StatsTotals, type ThemeId } from '../shared/types.js';

/**
 * Anonymous usage statistics: one number per day and key, such as "2026-12-25, theme.forest, 7".
 *
 * Only pass fixed words as keys. Nothing that says who caused an event may end up here: no IP
 * addresses, names, ids, quiz titles or answers.
 */
const FLUSH_MS = 60_000;

/** Days are UTC, so that they don't depend on the server's time zone. */
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const shiftDay = (day: string, by: number) => dayOf(Date.parse(day) + by * 86_400_000);

/** Numbers about people that are so small that they could point at someone are only shown as "few". */
export const maskSmall = (n: number): Count => (n > 0 && n < STATS_FEW ? 'few' : n);

/** Keys that count people or their visits. */
const ABOUT_PEOPLE = /^(players|challenge\.players|lang\.|view\.)/;

export class Stats {
  private sums = new Map<string, number>();
  private peaks = new Map<string, number>();
  private timer: NodeJS.Timeout;

  constructor(
    private db: DatabaseSync,
    private on: boolean,
    private now: () => number = Date.now,
  ) {
    db.exec('CREATE TABLE IF NOT EXISTS stats (day TEXT NOT NULL, key TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, key)) WITHOUT ROWID');
    this.timer = setInterval(() => {
      try {
        this.flush();
      } catch (e) {
        console.error('Saving statistics failed', e);
      }
    }, FLUSH_MS);
    this.timer.unref();
  }

  get enabled(): boolean {
    return this.on;
  }

  /** Turning it off stops counting. Numbers from before stay. */
  setEnabled(on: boolean): void {
    this.flush();
    this.on = on;
  }

  add(key: string, n = 1): void {
    if (!this.on || n <= 0) return;
    const k = `${dayOf(this.now())} ${key}`;
    this.sums.set(k, (this.sums.get(k) ?? 0) + n);
  }

  /** Keeps the highest value of the day. */
  peak(key: string, n: number): void {
    if (!this.on || n <= 0) return;
    const k = `${dayOf(this.now())} ${key}`;
    this.peaks.set(k, Math.max(this.peaks.get(k) ?? 0, n));
  }

  /** A live game left the lobby. */
  gameStarted(g: { questions: Question[]; theme: ThemeId; options: GameOptions; players: number; withAccount: boolean }): void {
    this.add('games.started');
    this.add('players', g.players);
    this.add(g.withAccount ? 'host.account' : 'host.open');
    const { teamMode, powerUps, battleRoyale } = g.options;
    if (teamMode) this.add('mode.team');
    if (powerUps) this.add('mode.power');
    if (battleRoyale) this.add('mode.royale');
    if (!teamMode && !powerUps && !battleRoyale) this.add('mode.classic');
    this.content(g.questions, g.theme);
  }

  gameFinished(ms: number): void {
    this.add('games.finished');
    this.add('games.seconds', Math.round(ms / 1000));
  }

  challengeCreated(questions: Question[], theme: ThemeId): void {
    this.add('challenges');
    this.content(questions, theme);
  }

  private content(questions: Question[], theme: ThemeId): void {
    this.add(`theme.${theme}`);
    for (const q of questions) this.add(`type.${q.type}`);
  }

  /** Writes what was counted since the last time. */
  flush(): void {
    if (!this.sums.size && !this.peaks.size) return;
    const save = (counts: Map<string, number>, update: string) => {
      const stmt = this.db.prepare(`INSERT INTO stats (day, key, n) VALUES (?, ?, ?) ON CONFLICT(day, key) DO UPDATE SET n = ${update}`);
      for (const [k, n] of counts) stmt.run(k.slice(0, 10), k.slice(11), Math.round(n));
    };
    this.db.exec('BEGIN');
    try {
      save(this.sums, 'n + excluded.n');
      save(this.peaks, 'max(n, excluded.n)');
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
    this.sums.clear();
    this.peaks.clear();
  }

  /** Totals of the last 7, 30 or 90 days, or of the last 12 months (range 365), up to today. */
  totals(range: StatsRange): StatsTotals {
    this.flush();
    const today = dayOf(this.now());
    const monthly = range === 365;
    const buckets: string[] = [];
    if (monthly) {
      const [y, m] = today.split('-').map(Number);
      for (let i = 11; i >= 0; i--) buckets.push(new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
    } else {
      for (let i = range - 1; i >= 0; i--) buckets.push(shiftDay(today, -i));
    }
    const from = monthly ? `${buckets[0]}-01` : buckets[0];
    const perBucket = this.db
      .prepare(`SELECT substr(day, 1, ?) AS bucket, key, SUM(n) AS n FROM stats WHERE day >= ? AND key IN ('games.started', 'players') GROUP BY bucket, key`)
      .all(monthly ? 7 : 10, from) as { bucket: string; key: string; n: number }[];
    const at = (bucket: string, key: string) => perBucket.find((r) => r.bucket === bucket && r.key === key)?.n ?? 0;
    const rows = this.db
      .prepare(`SELECT key, SUM(n) AS sum, MAX(n) AS max FROM stats WHERE day >= ? GROUP BY key`)
      .all(from) as { key: string; sum: number; max: number }[];
    const raw = new Map(rows.map((r) => [r.key, r.key === 'games.peak' ? r.max : r.sum]));
    const n = (key: string) => raw.get(key) ?? 0;
    const average = (sum: number, count: number) => (count > 0 ? sum / count : null);
    const counts: Record<string, Count> = {};
    for (const [key, value] of raw) counts[key] = ABOUT_PEOPLE.test(key) ? maskSmall(value) : value;
    return {
      enabled: this.on,
      from,
      perBucket: buckets.map((b) => ({ bucket: b, games: at(b, 'games.started'), players: maskSmall(at(b, 'players')) })),
      counts,
      playersPerGame: n('players') < STATS_FEW ? null : average(n('players'), n('games.started')),
      gameSeconds: average(n('games.seconds'), n('games.finished')),
      responseMs: average(n('api.ms'), n('api.requests')),
    };
  }

  close(): void {
    clearInterval(this.timer);
    this.flush();
  }
}
