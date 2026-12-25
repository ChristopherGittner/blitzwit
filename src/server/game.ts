import { describeAnswer, evaluate, normalizeText, pointsFor, type Evaluation } from '../shared/scoring.js';
import { makeShuffle, playableQuestion, randomId, toPublicQuestion, usesShuffle } from '../shared/quiz.js';
import { cloudWords, containsRude, maskRude } from '../shared/text.js';
import {
  AVATARS,
  isScored,
  TEAM_COUNT_MAX,
  type Answer,
  type Badge,
  type BadgeId,
  type GameOptions,
  type PowerUp,
  type HostView,
  type Idea,
  type LeaderEntry,
  type Phase,
  type PlayerResult,
  type PlayerView,
  type PublicQuestion,
  type Question,
  type Quiz,
  type Report,
  type RevealData,
  type TeamEntry,
} from '../shared/types.js';
import { randomNickname } from './nicknames.js';

export const GET_READY_MS = 4000;
export const VOTE_MS = 30_000;
export const MAX_VOTES = 3;
export const MAX_PLAYERS = Number(process.env.MAX_PLAYERS ?? 500);
export const NAME_MAX = 20;

export interface GameIO {
  toHost(view: HostView): void;
  toPlayer(playerId: string, view: PlayerView): void;
  kick(playerId: string): void;
  finished(report: Report): void;
}

interface AnswerRecord {
  answer: Answer;
  elapsedMs: number;
  ev: Evaluation;
  points: number;
}

interface Player {
  id: string;
  token: string;
  name: string;
  avatar: string;
  team?: number;
  score: number;
  streak: number;
  connected: boolean;
  prevRank?: number;
  answers: (AnswerRecord | undefined)[];
  lastResult?: PlayerResult;
  /** Power-ups not used yet, and what is active for the current question. */
  powers: Record<PowerUp, boolean>;
  active: { double?: boolean; freezeAt?: number; hidden?: number[] };
  /** battle royale: index of the question that knocked this player out. */
  out?: number;
  maxStreak: number;
  bestClimb: number;
}

interface BrainstormIdea extends Idea {
  authors: Set<string>;
  key: string;
}

export interface JoinRequest {
  name?: unknown;
  token?: unknown;
  avatar?: unknown;
  team?: unknown;
}

export type JoinResult =
  | { ok: true; playerId: string; token: string; name: string }
  | { ok: false; error: string };

export class Game {
  readonly hostToken = randomId(24);
  /** Secret for the read-only TV / spectator view. */
  readonly tvToken = randomId(20);
  readonly questions: Question[];
  phase: Phase = 'lobby';
  qIndex = -1;
  locked = false;
  hostConnected = true;
  lastActivity = Date.now();
  private players = new Map<string, Player>();
  private kicked = new Set<string>();
  private questionStart = 0;
  private deadline = 0;
  private timerTotal = 0;
  private timer?: NodeJS.Timeout;
  /** display index -> original index, per question */
  private shuffles: number[][] = [];
  private reveal?: RevealData;
  private reportId?: string;
  // Brainstorm state for the current question.
  private ideas: BrainstormIdea[] = [];
  private votes = new Map<string, number[]>();
  private voted = false;
  // Buzzer state for the current question.
  private buzzedBy?: string;
  private pausedLeft = 0;

  constructor(
    readonly pin: string,
    readonly quiz: Quiz,
    readonly options: GameOptions,
    private io: GameIO,
    /** A test game with bots: its results are not saved. */
    readonly test = false,
  ) {
    this.options = { ...options, teamCount: Math.min(Math.max(options.teamCount, 2), TEAM_COUNT_MAX) };
    this.questions = quiz.questions.map(playableQuestion);
    this.shuffles = this.questions.map((q) => makeShuffle(q, options.shuffleAnswers, shuffle, shuffleNotIdentity));
  }

  // ---------- players ----------

  join(req: JoinRequest): JoinResult {
    this.touch();
    const token = typeof req.token === 'string' ? req.token : undefined;
    if (token) {
      const existing = [...this.players.values()].find((p) => p.token === token);
      if (existing) {
        existing.connected = true;
        this.broadcast();
        return { ok: true, playerId: existing.id, token: existing.token, name: existing.name };
      }
      if (this.kicked.has(token)) return { ok: false, error: 'error.kicked' };
    }
    if (this.locked) return { ok: false, error: 'error.locked' };
    if (this.phase === 'podium') return { ok: false, error: 'error.gameOver' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, error: 'error.full' };
    const name = this.options.nicknameGenerator ? this.uniqueNickname() : cleanName(req.name);
    if (!name) return { ok: false, error: 'error.nameRequired' };
    if (this.options.wordFilter && containsRude(name)) return { ok: false, error: 'error.nameRude' };
    if (this.nameTaken(name)) return { ok: false, error: 'error.nameTaken' };
    const avatar =
      typeof req.avatar === 'string' && AVATARS.includes(req.avatar)
        ? req.avatar
        : AVATARS[Math.floor(Math.random() * AVATARS.length)];
    const p: Player = {
      id: randomId(10),
      token: randomId(24),
      name,
      avatar,
      team: this.options.teamMode ? this.pickTeam(req.team) : undefined,
      score: 0,
      streak: 0,
      connected: true,
      answers: [],
      powers: { double: true, fifty: true, freeze: true },
      active: {},
      maxStreak: 0,
      bestClimb: 0,
    };
    this.players.set(p.id, p);
    this.broadcast();
    return { ok: true, playerId: p.id, token: p.token, name };
  }

  private pickTeam(wanted: unknown): number {
    const n = this.options.teamCount;
    if (Number.isInteger(wanted) && (wanted as number) >= 0 && (wanted as number) < n) return wanted as number;
    const sizes = Array.from({ length: n }, (_, t) => [...this.players.values()].filter((p) => p.team === t).length);
    return sizes.indexOf(Math.min(...sizes));
  }

  private nameTaken(name: string): boolean {
    const n = name.toLowerCase();
    return [...this.players.values()].some((p) => p.name.toLowerCase() === n);
  }

  private uniqueNickname(): string {
    for (let i = 0; i < 50; i++) {
      const n = randomNickname();
      if (!this.nameTaken(n)) return n;
    }
    return `${randomNickname()} ${Math.floor(Math.random() * 1000)}`;
  }

  setConnected(playerId: string, connected: boolean): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.connected = connected;
    this.checkAllDone();
  }

  kick(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    this.players.delete(playerId);
    this.kicked.add(p.token);
    this.io.kick(playerId);
    this.checkAllDone();
  }

  private checkAllDone(): void {
    if (this.phase === 'question' && this.allAnswered()) this.endQuestion();
    else if (this.phase === 'vote' && this.allVoted()) this.endVote();
    else this.broadcast();
  }

  setLocked(locked: boolean): void {
    this.locked = locked;
    this.broadcast();
  }

  hasPlayer(playerId: string): boolean {
    return this.players.has(playerId);
  }

  /** Display index -> original index of a question's answer options. */
  shuffleOf(questionIndex: number): number[] {
    return this.shuffles[questionIndex];
  }

  get playerCount(): number {
    return this.players.size;
  }

  // ---------- flow ----------

  start(): { ok: boolean; error?: string } {
    if (this.phase !== 'lobby') return { ok: false, error: 'error.alreadyStarted' };
    if (this.players.size === 0) return { ok: false, error: 'error.noPlayers' };
    this.goToQuestion(0);
    return { ok: true };
  }

  /** Host pressed "next". */
  next(): void {
    this.touch();
    const q = this.questions[this.qIndex];
    switch (this.phase) {
      case 'getready':
        this.openQuestion();
        break;
      case 'question':
        if (q?.type === 'slide') this.advance();
        else this.endQuestion();
        break;
      case 'vote':
        this.endVote();
        break;
      case 'reveal':
        if (this.options.battleRoyale && isScored(q.type) && this.alive().length <= 1) this.finish();
        else if (q.type === 'brainstorm' && !this.voted && this.ideas.length >= 2) this.startVote();
        else if (!isScored(q.type)) this.advance();
        else if (this.qIndex >= this.questions.length - 1) this.finish();
        else this.setPhase('scoreboard');
        break;
      case 'scoreboard':
        this.advance();
        break;
      default:
        break;
    }
  }

  /** Go to the next question, or the podium after the last. */
  private advance(): void {
    if (this.qIndex >= this.questions.length - 1) this.finish();
    else this.goToQuestion(this.qIndex + 1);
  }

  /** End the game early and go to the podium. */
  endNow(): void {
    if (this.phase === 'podium') return;
    if (this.phase === 'question' && this.questions[this.qIndex]?.type !== 'slide') this.endQuestion();
    this.finish();
  }

  private goToQuestion(i: number): void {
    this.qIndex = i;
    this.reveal = undefined;
    this.ideas = [];
    this.votes.clear();
    this.voted = false;
    this.buzzedBy = undefined;
    for (const p of this.players.values()) {
      p.lastResult = undefined;
      p.active = {};
    }
    if (this.questions[i].type === 'slide') {
      // Slides have no answers and no timer: show them straight away.
      this.clearTimer();
      this.deadline = 0;
      this.setPhase('question');
      return;
    }
    this.setPhase('getready');
    this.schedule(GET_READY_MS, () => this.openQuestion());
  }

  private openQuestion(): void {
    if (this.phase !== 'getready') return;
    const q = this.questions[this.qIndex];
    this.questionStart = Date.now();
    this.timerTotal = q.timeLimit * 1000;
    this.deadline = this.questionStart + this.timerTotal;
    this.setPhase('question');
    this.schedule(this.timerTotal + 300, () => this.endQuestion());
  }

  answer(playerId: string, questionIndex: number, raw: unknown): { ok: boolean; error?: string } {
    this.touch();
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'error.notInGame' };
    if (this.phase !== 'question' || questionIndex !== this.qIndex) return { ok: false, error: 'error.tooLate' };
    const q = this.questions[this.qIndex];
    if (q.type === 'slide') return { ok: false, error: 'error.badAnswer' };
    if (p.answers[this.qIndex]) return { ok: false, error: 'error.alreadyAnswered' };
    if (p.out !== undefined) return { ok: false, error: 'error.knockedOut' };
    if (!validAnswerShape(q, raw)) return { ok: false, error: 'error.badAnswer' };
    const shuffle = this.shuffles[this.qIndex];
    const normalized = this.cleanAnswer(this.toOriginal(raw, shuffle));
    // Time freeze: the scoring clock stopped when the power-up was used.
    const elapsedMs = Math.min(Date.now() - this.questionStart, q.timeLimit * 1000, p.active.freezeAt ?? Infinity);
    const ev = evaluate(q, normalized, usesShuffle(q) ? shuffle : undefined);
    p.answers[this.qIndex] = { answer: normalized, elapsedMs, ev, points: 0 };
    if (this.allAnswered()) this.endQuestion();
    else this.broadcast();
    return { ok: true };
  }

  // ---------- power-ups ----------

  /** Types where 50/50 makes sense: one correct tile among at least three. */
  private fiftyFits(q: Question): boolean {
    return ['quiz', 'oddone', 'audio'].includes(q.type) && q.choices.length >= 3 && q.choices.filter((c) => c.correct).length === 1;
  }

  usePower(playerId: string, kind: PowerUp): { ok: boolean; error?: string } {
    this.touch();
    const p = this.players.get(playerId);
    const q = this.questions[this.qIndex];
    if (!p) return { ok: false, error: 'error.notInGame' };
    if (!this.options.powerUps || !p.powers[kind]) return { ok: false, error: 'error.noPower' };
    if (this.phase !== 'question' || !q || !isScored(q.type) || q.type === 'buzzer' || p.answers[this.qIndex] || p.out !== undefined)
      return { ok: false, error: 'error.tooLate' };
    if (kind === 'fifty') {
      if (!this.fiftyFits(q)) return { ok: false, error: 'error.noFifty' };
      const shuffleMap = this.shuffles[this.qIndex];
      const wrong = shuffleMap.map((orig, disp) => (q.choices[orig].correct ? -1 : disp)).filter((d) => d >= 0);
      p.active.hidden = shuffle(wrong).slice(0, Math.floor(q.choices.length / 2));
    }
    if (kind === 'double') p.active.double = true;
    if (kind === 'freeze') p.active.freezeAt = Math.max(Date.now() - this.questionStart, 0);
    p.powers[kind] = false;
    this.broadcast();
    return { ok: true };
  }

  // ---------- buzzer ----------

  /** A player hits the buzzer: the clock stops and the host judges their spoken answer. */
  buzz(playerId: string, questionIndex: number): { ok: boolean; error?: string } {
    this.touch();
    const p = this.players.get(playerId);
    const q = this.questions[this.qIndex];
    if (!p) return { ok: false, error: 'error.notInGame' };
    if (this.phase !== 'question' || questionIndex !== this.qIndex || q?.type !== 'buzzer') return { ok: false, error: 'error.tooLate' };
    if (this.buzzedBy) return { ok: false, error: 'error.tooSlow' };
    if (p.answers[this.qIndex]) return { ok: false, error: 'error.alreadyAnswered' };
    this.buzzedBy = p.id;
    this.pausedLeft = Math.max(this.deadline - Date.now(), 0);
    this.clearTimer();
    p.answers[this.qIndex] = {
      answer: { kind: 'buzz', correct: false },
      elapsedMs: Math.min(Date.now() - this.questionStart, q.timeLimit * 1000),
      ev: { correct: false, quality: 0, neutral: false },
      points: 0,
    };
    this.broadcast();
    return { ok: true };
  }

  /** Host decides whether the buzzing player's answer was right. */
  judge(correct: boolean): void {
    this.touch();
    const p = this.buzzedBy ? this.players.get(this.buzzedBy) : undefined;
    if (this.phase !== 'question' || !p) return;
    const rec = p.answers[this.qIndex]!;
    rec.answer = { kind: 'buzz', correct };
    rec.ev = evaluate(this.questions[this.qIndex], rec.answer);
    this.buzzedBy = undefined;
    if (correct || this.allAnswered()) return this.endQuestion();
    // Wrong: the others may buzz again, the clock runs on.
    this.deadline = Date.now() + this.pausedLeft;
    this.schedule(this.pausedLeft + 300, () => this.endQuestion());
    this.broadcast();
  }

  private buzzView(p: Player): PlayerView['buzz'] {
    const q = this.questions[this.qIndex];
    if (this.phase !== 'question' || q?.type !== 'buzzer') return undefined;
    if (this.buzzedBy === p.id) return { state: 'you' };
    if (this.buzzedBy) return { state: 'other', name: this.players.get(this.buzzedBy)?.name };
    return { state: p.answers[this.qIndex] ? 'out' : 'open' };
  }

  /** Map choice indices from display order back to original order (order answers stay as display indices). */
  private toOriginal(a: Answer, shuffle: number[]): Answer {
    if (a.kind === 'choice') return { kind: 'choice', indices: [...new Set(a.indices.map((i) => shuffle[i]))] };
    return a;
  }

  private cleanAnswer(a: Answer): Answer {
    if (a.kind === 'text') {
      const value = a.value.trim().replace(/\s+/g, ' ');
      return { kind: 'text', value: this.options.wordFilter ? maskRude(value) : value };
    }
    if (a.kind === 'ideas') {
      const values = a.values.map((v) => v.trim().replace(/\s+/g, ' ')).filter(Boolean);
      return { kind: 'ideas', values: this.options.wordFilter ? values.map(maskRude) : values };
    }
    return a;
  }

  private activePlayers(): Player[] {
    return [...this.players.values()].filter((p) => p.connected && p.out === undefined);
  }

  /** battle royale: players still in the game. */
  private alive(): Player[] {
    return [...this.players.values()].filter((p) => p.out === undefined);
  }

  private allAnswered(): boolean {
    const active = this.activePlayers();
    return active.length > 0 && active.every((p) => p.answers[this.qIndex]);
  }

  private endQuestion(): void {
    if (this.phase !== 'question') return;
    this.clearTimer();
    this.buzzedBy = undefined;
    const q = this.questions[this.qIndex];
    const ranksBefore = this.rankMap();
    const scored = isScored(q.type);
    for (const p of this.players.values()) {
      p.prevRank = ranksBefore.get(p.id);
      const rec = p.answers[this.qIndex];
      if (!scored) {
        p.lastResult = { correct: false, points: 0, streak: p.streak, neutral: true, answered: !!rec };
        continue;
      }
      if (p.out !== undefined) continue;
      if (rec?.ev.correct) {
        p.streak += 1;
        p.maxStreak = Math.max(p.maxStreak, p.streak);
        rec.points = pointsFor(q, rec.ev, rec.elapsedMs, p.streak, this.options.streakBonus) * (p.active.double ? 2 : 1);
        p.score += rec.points;
      } else {
        p.streak = 0;
      }
      p.lastResult = {
        correct: !!rec?.ev.correct,
        points: rec?.points ?? 0,
        streak: p.streak,
        neutral: false,
        answered: !!rec,
      };
    }
    const knockedOut = scored ? this.knockOut(q) : [];
    if (scored) {
      const ranksAfter = this.rankMap();
      for (const p of this.players.values()) {
        const before = ranksBefore.get(p.id);
        const after = ranksAfter.get(p.id);
        if (before && after && this.qIndex > 0) p.bestClimb = Math.max(p.bestClimb, before - after);
      }
    }
    if (q.type === 'brainstorm') this.collectIdeas();
    this.reveal = this.buildReveal(q);
    if (knockedOut.length) this.reveal.knockedOut = knockedOut.map((p) => p.name);
    this.setPhase('reveal');
  }

  /** battle royale: everyone still in who missed is out, unless that would knock out everybody. */
  private knockOut(q: Question): Player[] {
    if (!this.options.battleRoyale || q.type === 'buzzer') return [];
    const alive = this.alive();
    const missed = alive.filter((p) => !p.answers[this.qIndex]?.ev.correct);
    if (missed.length === 0 || missed.length === alive.length) return [];
    for (const p of missed) {
      p.out = this.qIndex;
      if (p.lastResult) p.lastResult = { ...p.lastResult };
    }
    return missed;
  }

  // ---------- brainstorm ----------

  private collectIdeas(): void {
    const byKey = new Map<string, BrainstormIdea>();
    for (const p of this.players.values()) {
      const rec = p.answers[this.qIndex];
      if (rec?.answer.kind !== 'ideas') continue;
      for (const text of rec.answer.values) {
        const key = normalizeText(text);
        if (!key) continue;
        const idea = byKey.get(key) ?? { id: byKey.size, text, votes: 0, authors: new Set<string>(), key };
        idea.authors.add(p.id);
        byKey.set(key, idea);
      }
    }
    this.ideas = [...byKey.values()];
  }

  private startVote(): void {
    this.votes.clear();
    this.timerTotal = VOTE_MS;
    this.deadline = Date.now() + VOTE_MS;
    this.setPhase('vote');
    this.schedule(VOTE_MS + 300, () => this.endVote());
  }

  vote(playerId: string, ids: unknown): { ok: boolean; error?: string } {
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'error.notInGame' };
    if (this.phase !== 'vote') return { ok: false, error: 'error.tooLate' };
    if (this.votes.has(playerId)) return { ok: false, error: 'error.alreadyAnswered' };
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_VOTES) return { ok: false, error: 'error.badAnswer' };
    const unique = [...new Set(ids)];
    const valid = unique.every((id) => {
      const idea = this.ideas.find((i) => i.id === id);
      return idea && !idea.authors.has(playerId);
    });
    if (!valid) return { ok: false, error: 'error.badAnswer' };
    this.votes.set(playerId, unique as number[]);
    if (this.allVoted()) this.endVote();
    else this.broadcast();
    return { ok: true };
  }

  private allVoted(): boolean {
    // Players who can't vote for anything (only own ideas) don't hold up the vote.
    const voters = this.activePlayers().filter((p) => this.ideas.some((i) => !i.authors.has(p.id)));
    return voters.length > 0 && voters.every((p) => this.votes.has(p.id));
  }

  private endVote(): void {
    if (this.phase !== 'vote') return;
    this.clearTimer();
    for (const idea of this.ideas) idea.votes = 0;
    for (const ids of this.votes.values()) for (const id of ids) {
      const idea = this.ideas.find((i) => i.id === id);
      if (idea) idea.votes++;
    }
    this.voted = true;
    this.reveal = this.buildReveal(this.questions[this.qIndex]);
    this.setPhase('reveal');
  }

  private badges?: Badge[];

  /** Achievement badges for the podium: one winner per badge, only when it was earned. */
  private computeBadges(): Badge[] {
    const ps = [...this.players.values()];
    const scoredQs = this.questions.map((q, i) => (isScored(q.type) ? i : -1)).filter((i) => i >= 0 && i <= this.qIndex);
    const best = (badge: BadgeId, value: (p: Player) => number, min: number, lowerIsBetter = false): Badge | undefined => {
      const ranked = ps
        .map((p) => ({ p, v: value(p) }))
        .filter((x) => Number.isFinite(x.v) && (lowerIsBetter ? x.v <= min : x.v >= min))
        .sort((a, b) => (lowerIsBetter ? a.v - b.v : b.v - a.v) || b.p.score - a.p.score);
      const w = ranked[0]?.p;
      return w && { badge, name: w.name, avatar: w.avatar };
    };
    const correctTimes = (p: Player) => scoredQs.map((i) => p.answers[i]).filter((r) => r?.ev.correct).map((r) => r!.elapsedMs);
    const out = [
      best('speedster', (p) => {
        const t = correctTimes(p);
        return t.length ? t.reduce((a, b) => a + b, 0) / t.length : Infinity;
      }, Infinity, true),
      best('onfire', (p) => p.maxStreak, 3),
      best('sharpshooter', (p) => (scoredQs.length >= 3 ? correctTimes(p).length / scoredQs.length : 0), 0.8),
      best('climber', (p) => p.bestClimb, 2),
      this.options.battleRoyale ? best('survivor', (p) => (p.out === undefined ? 1 : 0), 1) : undefined,
    ];
    return out.filter((b): b is Badge => !!b);
  }

  private finish(): void {
    this.clearTimer();
    this.badges ??= this.computeBadges();
    this.setPhase('podium');
    if (!this.reportId && !this.test) {
      const report = this.buildReport();
      this.reportId = report.id;
      this.io.finished(report);
      this.broadcast();
    }
  }

  private setPhase(phase: Phase): void {
    this.phase = phase;
    this.broadcast();
  }

  private schedule(ms: number, fn: () => void): void {
    this.clearTimer();
    this.timer = setTimeout(fn, ms);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  dispose(): void {
    this.clearTimer();
  }

  private touch(): void {
    this.lastActivity = Date.now();
  }

  // ---------- views ----------

  private sorted(): Player[] {
    // battle royale: survivors first, then whoever lasted longest; points break ties.
    const lasted = (p: Player) => (this.options.battleRoyale ? (p.out ?? Number.MAX_SAFE_INTEGER) : 0);
    return [...this.players.values()].sort((a, b) => lasted(b) - lasted(a) || b.score - a.score || a.name.localeCompare(b.name));
  }

  private rankMap(): Map<string, number> {
    const m = new Map<string, number>();
    let rank = 0;
    let lastScore = Number.NaN;
    let lastOut: number | undefined = -1;
    this.sorted().forEach((p, i) => {
      const out = this.options.battleRoyale ? p.out : undefined;
      if (p.score !== lastScore || out !== lastOut) rank = i + 1;
      lastScore = p.score;
      lastOut = out;
      m.set(p.id, rank);
    });
    return m;
  }

  leaderboard(limit = 10): LeaderEntry[] {
    const ranks = this.rankMap();
    return this.sorted()
      .slice(0, limit)
      .map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        score: p.score,
        rank: ranks.get(p.id)!,
        prevRank: p.prevRank,
        streak: p.streak,
      }));
  }

  /** Team score = average of members, so uneven teams stay fair. */
  teams(): TeamEntry[] | undefined {
    if (!this.options.teamMode) return undefined;
    const entries = Array.from({ length: this.options.teamCount }, (_, team) => {
      const members = [...this.players.values()].filter((p) => p.team === team);
      const score = members.length ? Math.round(members.reduce((s, p) => s + p.score, 0) / members.length) : 0;
      return { team, score, members: members.length, rank: 0 };
    });
    const sorted = [...entries].sort((a, b) => b.score - a.score);
    for (const e of entries) e.rank = sorted.findIndex((s) => s.score === e.score) + 1;
    return entries.sort((a, b) => a.rank - b.rank || a.team - b.team);
  }

  private publicQuestion(): PublicQuestion | undefined {
    const q = this.questions[this.qIndex];
    if (!q) return undefined;
    return toPublicQuestion(q, this.shuffles[this.qIndex]);
  }

  private remainingMs(): number {
    if (this.buzzedBy) return this.pausedLeft;
    return this.phase === 'question' || this.phase === 'vote' ? Math.max(this.deadline - Date.now(), 0) : 0;
  }

  private answeredCount(): number {
    if (this.phase === 'vote') return this.votes.size;
    return [...this.players.values()].filter((p) => p.answers[this.qIndex]).length;
  }

  private buildReveal(q: Question): RevealData {
    const shuffle = this.shuffles[this.qIndex];
    const recs = [...this.players.values()].map((p) => p.answers[this.qIndex]).filter((r): r is AnswerRecord => !!r);
    const data: RevealData = { counts: [], correct: [], answeredCount: recs.length };
    const numbers = () => recs.map((r) => (r.answer.kind === 'number' ? r.answer.value : NaN)).filter(Number.isFinite);
    const texts = () => recs.map((r) => (r.answer.kind === 'text' ? r.answer.value : '')).filter(Boolean);
    switch (q.type) {
      case 'quiz':
      case 'truefalse':
      case 'poll':
      case 'oddone':
      case 'audio': {
        const origCounts = q.choices.map(() => 0);
        for (const r of recs) if (r.answer.kind === 'choice') for (const i of r.answer.indices) origCounts[i]++;
        data.counts = shuffle.map((i) => origCounts[i]);
        data.correct =
          q.type === 'poll' ? [] : shuffle.map((orig, disp) => (q.choices[orig].correct ? disp : -1)).filter((d) => d >= 0);
        break;
      }
      case 'typeanswer': {
        data.accepted = q.accepted;
        const tally = new Map<string, { text: string; count: number; correct: boolean }>();
        for (const r of recs) {
          if (r.answer.kind !== 'text') continue;
          const key = r.answer.value.trim().toLowerCase();
          const t = tally.get(key) ?? { text: r.answer.value.trim(), count: 0, correct: r.ev.correct };
          t.count++;
          tally.set(key, t);
        }
        data.topTexts = [...tally.values()].sort((a, b) => b.count - a.count).slice(0, 8);
        break;
      }
      case 'slider':
        data.sliderAnswer = q.slider.answer;
        data.sliderTolerance = q.slider.tolerance;
        data.sliderValues = numbers();
        break;
      case 'order':
        data.correctOrder = q.choices.map((c) => c.text);
        data.orderCorrectCount = recs.filter((r) => r.ev.correct).length;
        break;
      case 'estimate': {
        const guesses = [...this.players.values()]
          .map((p) => ({ p, a: p.answers[this.qIndex]?.answer }))
          .filter((x): x is { p: Player; a: { kind: 'number'; value: number } } => x.a?.kind === 'number');
        const dist = (v: number) => Math.abs(v - q.estimate.answer);
        data.estimate = {
          answer: q.estimate.answer,
          unit: q.estimate.unit,
          values: guesses.map((g) => g.a.value),
          closest: [...guesses]
            .sort((a, b) => dist(a.a.value) - dist(b.a.value))
            .slice(0, 3)
            .map((g) => ({ name: g.p.name, avatar: g.p.avatar, value: g.a.value })),
        };
        break;
      }
      case 'match':
        data.pairs = q.choices.map((c) => ({ left: c.text, right: c.match ?? '' }));
        data.allCorrectCount = recs.filter((r) => r.ev.correct).length;
        break;
      case 'groups':
        data.groupSolution = q.groups.map((name, g) => ({ name, items: q.choices.filter((c) => c.group === g).map((c) => c.text) }));
        data.allCorrectCount = recs.filter((r) => r.ev.correct).length;
        break;
      case 'buzzer': {
        data.accepted = q.accepted;
        const winner = [...this.players.values()].find((p) => p.answers[this.qIndex]?.ev.correct);
        if (winner) data.buzzWinner = { name: winner.name, avatar: winner.avatar };
        break;
      }
      case 'pin':
      case 'droppin':
        data.points = recs
          .filter((r) => r.answer.kind === 'point')
          .map((r) => {
            const a = r.answer as { x: number; y: number };
            return { x: a.x, y: a.y, correct: r.ev.correct };
          });
        if (q.type === 'pin') data.pinArea = q.pinArea;
        data.correct = [];
        break;
      case 'scale':
      case 'nps': {
        const vals = numbers();
        const lo = q.type === 'nps' ? 0 : 1;
        const hi = q.type === 'nps' ? 10 : q.scale.steps;
        data.counts = Array.from({ length: hi - lo + 1 }, (_, i) => vals.filter((v) => v === lo + i).length);
        data.average = vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : undefined;
        if (q.type === 'nps') {
          const promoters = vals.filter((v) => v >= 9).length;
          const detractors = vals.filter((v) => v <= 6).length;
          const passives = vals.length - promoters - detractors;
          data.nps = {
            promoters,
            passives,
            detractors,
            score: vals.length ? Math.round(((promoters - detractors) / vals.length) * 100) : 0,
          };
        }
        break;
      }
      case 'wordcloud':
        data.words = cloudWords(texts().filter((t) => !t.includes('*')));
        break;
      case 'openended':
        data.texts = texts();
        break;
      case 'brainstorm':
        data.ideas = this.ideas
          .map(({ id, text, votes }) => ({ id, text, votes }))
          .sort((a, b) => (this.voted ? b.votes - a.votes : 0) || a.id - b.id);
        data.voted = this.voted;
        break;
      case 'slide':
        break;
    }
    return data;
  }

  hostView(): HostView {
    const q = this.questions[this.qIndex];
    const buzzer = q?.type === 'buzzer';
    const buzzing = this.buzzedBy ? this.players.get(this.buzzedBy) : undefined;
    const showQuestion = ['getready', 'question', 'reveal', 'vote'].includes(this.phase);
    return {
      pin: this.pin,
      phase: this.phase,
      quizTitle: this.quiz.title,
      theme: this.quiz.theme,
      questionIndex: this.qIndex,
      questionCount: this.questions.length,
      question: showQuestion ? this.publicQuestion() : undefined,
      remainingMs: this.remainingMs(),
      totalMs: this.timerTotal,
      players: [...this.players.values()].map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        team: p.team,
        score: p.score,
        connected: p.connected,
      })),
      answeredCount: this.answeredCount(),
      reveal: this.phase === 'reveal' || this.phase === 'vote' ? this.reveal : undefined,
      leaderboard: this.leaderboard(this.phase === 'podium' ? 10 : 5),
      teams: this.teams(),
      locked: this.locked,
      options: this.options,
      reportId: this.reportId,
      buzz: buzzer && buzzing ? { playerId: buzzing.id, name: buzzing.name, avatar: buzzing.avatar } : undefined,
      alive: this.options.battleRoyale ? this.alive().length : undefined,
      badges: this.phase === 'podium' ? this.badges : undefined,
      paused: !!this.buzzedBy,
      answerKey: buzzer && this.phase === 'question' ? q.accepted : undefined,
      tvToken: this.tvToken,
      test: this.test || undefined,
    };
  }

  playerView(playerId: string): PlayerView | undefined {
    const p = this.players.get(playerId);
    if (!p) return undefined;
    const ranks = this.rankMap();
    const rank = ranks.get(p.id) ?? 0;
    const sorted = this.sorted();
    const idx = sorted.findIndex((x) => x.id === p.id);
    const aheadP = idx > 0 ? sorted[idx - 1] : undefined;
    const showQ = ['getready', 'question', 'reveal', 'vote'].includes(this.phase);
    const teams = this.teams();
    return {
      pin: this.pin,
      phase: this.phase,
      theme: this.quiz.theme,
      playerId: p.id,
      name: p.name,
      avatar: p.avatar,
      team: p.team,
      teamRank: teams?.find((t) => t.team === p.team)?.rank,
      score: p.score,
      rank,
      playerCount: this.players.size,
      questionIndex: this.qIndex,
      questionCount: this.questions.length,
      question: showQ ? this.publicQuestion() : undefined,
      remainingMs: this.remainingMs(),
      totalMs: this.timerTotal,
      answered: !!p.answers[this.qIndex],
      result: this.phase === 'reveal' || this.phase === 'scoreboard' ? p.lastResult : undefined,
      showText: this.options.showTextOnDevices,
      ahead: aheadP && aheadP.score > p.score ? { name: aheadP.name, gap: aheadP.score - p.score } : undefined,
      voteIdeas:
        this.phase === 'vote' ? this.ideas.filter((i) => !i.authors.has(p.id)).map(({ id, text }) => ({ id, text })) : undefined,
      voted: this.phase === 'vote' ? this.votes.has(p.id) : undefined,
      buzz: this.buzzView(p),
      paused: !!this.buzzedBy,
      powerUps: this.options.powerUps ? { ...p.powers } : undefined,
      active: this.options.powerUps ? { double: p.active.double, freeze: p.active.freezeAt !== undefined, hidden: p.active.hidden } : undefined,
      out: this.options.battleRoyale ? p.out !== undefined : undefined,
      alive: this.options.battleRoyale ? this.alive().length : undefined,
      badges: this.phase === 'podium' ? this.badges?.filter((b) => b.name === p.name).map((b) => b.badge) : undefined,
    };
  }

  broadcast(): void {
    // Always sent: the TV view gets a copy even while the host's own screen is reconnecting.
    this.io.toHost(this.hostView());
    for (const p of this.players.values()) {
      if (!p.connected) continue;
      const v = this.playerView(p.id);
      if (v) this.io.toPlayer(p.id, v);
    }
  }

  private buildReport(): Report {
    const ranks = this.rankMap();
    return {
      id: randomId(12),
      kind: 'live',
      quizId: this.quiz.id,
      quizTitle: this.quiz.title,
      playedAt: new Date().toISOString(),
      questions: this.questions.map((q) => ({ text: q.text, type: q.type })),
      players: this.sorted().map((p) => ({
        name: p.name,
        team: p.team,
        score: p.score,
        rank: ranks.get(p.id)!,
        answers: this.questions.map((q, i) => {
          const r = p.answers[i];
          return {
            answer: describeAnswer(q, r?.answer, usesShuffle(q) ? this.shuffles[i] : undefined),
            correct: !!r?.ev.correct,
            points: r?.points ?? 0,
            timeMs: r ? r.elapsedMs : null,
          };
        }),
      })),
      teams: this.teams(),
    };
  }
}

export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}

const inUnit = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

export function validAnswerShape(q: Question, a: unknown): a is Answer {
  if (!a || typeof a !== 'object') return false;
  const o = a as Record<string, unknown>;
  const n = q.choices.length;
  const isIdx = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
  const isInt = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  switch (q.type) {
    case 'quiz':
    case 'truefalse':
    case 'poll':
    case 'oddone':
    case 'audio':
      return o.kind === 'choice' && Array.isArray(o.indices) && o.indices.length <= n && o.indices.every(isIdx);
    case 'typeanswer':
      return o.kind === 'text' && typeof o.value === 'string' && o.value.length <= 100;
    case 'wordcloud':
      return o.kind === 'text' && typeof o.value === 'string' && o.value.trim().length > 0 && o.value.length <= 40;
    case 'openended':
      return o.kind === 'text' && typeof o.value === 'string' && o.value.trim().length > 0 && o.value.length <= 250;
    case 'slider':
      return o.kind === 'number' && typeof o.value === 'number' && Number.isFinite(o.value);
    case 'scale':
      return o.kind === 'number' && isInt(o.value, 1, q.scale.steps);
    case 'nps':
      return o.kind === 'number' && isInt(o.value, 0, 10);
    case 'pin':
    case 'droppin':
      return o.kind === 'point' && inUnit(o.x) && inUnit(o.y);
    case 'brainstorm':
      return (
        o.kind === 'ideas' &&
        Array.isArray(o.values) &&
        o.values.length >= 1 &&
        o.values.length <= q.maxIdeas &&
        o.values.every((v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 80)
      );
    case 'order':
      return (
        o.kind === 'order' &&
        Array.isArray(o.order) &&
        o.order.length === n &&
        o.order.every(isIdx) &&
        new Set(o.order).size === n
      );
    case 'estimate':
      return o.kind === 'number' && typeof o.value === 'number' && Number.isFinite(o.value);
    case 'match':
      return (
        o.kind === 'pairs' &&
        Array.isArray(o.pairs) &&
        o.pairs.length === n &&
        o.pairs.every(isIdx) &&
        new Set(o.pairs).size === n
      );
    case 'groups':
      return o.kind === 'groups' && Array.isArray(o.groups) && o.groups.length === n && o.groups.every((g) => isInt(g, 0, q.groups.length - 1));
    case 'buzzer':
    case 'slide':
      return false;
  }
}

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function shuffleNotIdentity(ids: number[]): number[] {
  if (ids.length < 2) return ids;
  for (let i = 0; i < 10; i++) {
    const s = shuffle(ids);
    if (s.some((v, j) => v !== j)) return s;
  }
  return [...ids].reverse();
}
