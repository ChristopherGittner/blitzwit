import { describeAnswer, evaluate, pointsFor, type Evaluation } from '../shared/scoring.js';
import { playableQuestion, randomId } from '../shared/quiz.js';
import type {
  Answer,
  GameOptions,
  HostView,
  LeaderEntry,
  Phase,
  PlayerResult,
  PlayerView,
  PublicQuestion,
  Question,
  Quiz,
  Report,
  RevealData,
} from '../shared/types.js';
import { randomNickname } from './nicknames.js';

export const GET_READY_MS = 4000;
export const MAX_PLAYERS = 300;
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
  score: number;
  streak: number;
  connected: boolean;
  prevRank?: number;
  answers: (AnswerRecord | undefined)[];
  lastResult?: PlayerResult;
}

export type JoinResult =
  | { ok: true; playerId: string; token: string; name: string }
  | { ok: false; error: string };

export class Game {
  readonly hostToken = randomId(24);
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
  private timer?: NodeJS.Timeout;
  /** display index -> original index, per question */
  private shuffles: number[][] = [];
  private reveal?: RevealData;
  private reportId?: string;

  constructor(
    readonly pin: string,
    readonly quiz: Quiz,
    readonly options: GameOptions,
    private io: GameIO,
  ) {
    this.questions = quiz.questions.map(playableQuestion);
    this.shuffles = this.questions.map((q) => {
      const ids = q.choices.map((_, i) => i);
      if (q.type === 'order') return shuffleNotIdentity(ids);
      if (q.type === 'quiz' && options.shuffleAnswers) return shuffle(ids);
      return ids;
    });
  }

  // ---------- players ----------

  join(rawName: string, token?: string): JoinResult {
    this.touch();
    if (token) {
      const existing = [...this.players.values()].find((p) => p.token === token);
      if (existing) {
        existing.connected = true;
        this.broadcast();
        return { ok: true, playerId: existing.id, token: existing.token, name: existing.name };
      }
    }
    if (token && this.kicked.has(token)) return { ok: false, error: 'error.kicked' };
    if (this.locked) return { ok: false, error: 'error.locked' };
    if (this.phase === 'podium') return { ok: false, error: 'error.gameOver' };
    if (this.players.size >= MAX_PLAYERS) return { ok: false, error: 'error.full' };
    let name = this.options.nicknameGenerator ? this.uniqueNickname() : cleanName(rawName);
    if (!name) return { ok: false, error: 'error.nameRequired' };
    if (this.nameTaken(name)) return { ok: false, error: 'error.nameTaken' };
    const p: Player = {
      id: randomId(10),
      token: randomId(24),
      name,
      score: 0,
      streak: 0,
      connected: true,
      answers: [],
    };
    this.players.set(p.id, p);
    this.broadcast();
    return { ok: true, playerId: p.id, token: p.token, name };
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
    // If the last missing player drops during a question, close it.
    if (!connected && this.phase === 'question' && this.allAnswered()) this.endQuestion();
    else this.broadcast();
  }

  kick(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p) return;
    this.players.delete(playerId);
    this.kicked.add(p.token);
    this.io.kick(playerId);
    if (this.phase === 'question' && this.allAnswered()) this.endQuestion();
    else this.broadcast();
  }

  setLocked(locked: boolean): void {
    this.locked = locked;
    this.broadcast();
  }

  hasPlayer(playerId: string): boolean {
    return this.players.has(playerId);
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
    switch (this.phase) {
      case 'getready':
        this.openQuestion();
        break;
      case 'question':
        this.endQuestion();
        break;
      case 'reveal':
        if (this.qIndex >= this.questions.length - 1) this.finish();
        else this.setPhase('scoreboard');
        break;
      case 'scoreboard':
        this.goToQuestion(this.qIndex + 1);
        break;
      default:
        break;
    }
  }

  /** End the game early and go to the podium. */
  endNow(): void {
    if (this.phase === 'podium') return;
    if (this.phase === 'question') this.endQuestion();
    this.finish();
  }

  private goToQuestion(i: number): void {
    this.qIndex = i;
    this.reveal = undefined;
    for (const p of this.players.values()) p.lastResult = undefined;
    this.setPhase('getready');
    this.schedule(GET_READY_MS, () => this.openQuestion());
  }

  private openQuestion(): void {
    if (this.phase !== 'getready') return;
    const q = this.questions[this.qIndex];
    this.questionStart = Date.now();
    this.deadline = this.questionStart + q.timeLimit * 1000;
    this.setPhase('question');
    this.schedule(q.timeLimit * 1000 + 300, () => this.endQuestion());
  }

  answer(playerId: string, questionIndex: number, answer: Answer): { ok: boolean; error?: string } {
    this.touch();
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'error.notInGame' };
    if (this.phase !== 'question' || questionIndex !== this.qIndex) return { ok: false, error: 'error.tooLate' };
    if (p.answers[this.qIndex]) return { ok: false, error: 'error.alreadyAnswered' };
    if (!validAnswerShape(this.questions[this.qIndex], answer)) return { ok: false, error: 'error.badAnswer' };
    const q = this.questions[this.qIndex];
    const shuffle = this.shuffles[this.qIndex];
    const normalized = this.toOriginal(q, answer, shuffle);
    const elapsedMs = Math.min(Date.now() - this.questionStart, q.timeLimit * 1000);
    const ev = evaluate(q, normalized, q.type === 'order' ? shuffle : undefined);
    p.answers[this.qIndex] = { answer: normalized, elapsedMs, ev, points: 0 };
    if (this.allAnswered()) this.endQuestion();
    else this.broadcast();
    return { ok: true };
  }

  /** Map choice indices from display order back to original order (order answers stay as display indices). */
  private toOriginal(q: Question, a: Answer, shuffle: number[]): Answer {
    if (a.kind === 'choice') return { kind: 'choice', indices: [...new Set(a.indices.map((i) => shuffle[i]))] };
    return a;
  }

  private allAnswered(): boolean {
    const active = [...this.players.values()].filter((p) => p.connected);
    return active.length > 0 && active.every((p) => p.answers[this.qIndex]);
  }

  private endQuestion(): void {
    if (this.phase !== 'question') return;
    this.clearTimer();
    const q = this.questions[this.qIndex];
    const ranksBefore = this.rankMap();
    for (const p of this.players.values()) {
      p.prevRank = ranksBefore.get(p.id);
      const rec = p.answers[this.qIndex];
      if (q.type === 'poll') {
        p.lastResult = { correct: false, points: 0, streak: p.streak, neutral: true, answered: !!rec };
        continue;
      }
      if (rec?.ev.correct) {
        p.streak += 1;
        rec.points = pointsFor(q, rec.ev, rec.elapsedMs, p.streak, this.options.streakBonus);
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
    this.reveal = this.buildReveal(q);
    this.setPhase('reveal');
  }

  private finish(): void {
    this.clearTimer();
    this.setPhase('podium');
    if (!this.reportId) {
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
    return [...this.players.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }

  private rankMap(): Map<string, number> {
    const m = new Map<string, number>();
    let rank = 0;
    let lastScore = Number.NaN;
    this.sorted().forEach((p, i) => {
      if (p.score !== lastScore) rank = i + 1;
      lastScore = p.score;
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
        score: p.score,
        rank: ranks.get(p.id)!,
        prevRank: p.prevRank,
        streak: p.streak,
      }));
  }

  private publicQuestion(): PublicQuestion | undefined {
    const q = this.questions[this.qIndex];
    if (!q) return undefined;
    const shuffle = this.shuffles[this.qIndex];
    return {
      type: q.type,
      text: q.text,
      image: q.image,
      timeLimit: q.timeLimit,
      points: q.points,
      choices: shuffle.map((i) => q.choices[i].text),
      correctCount: q.type === 'quiz' ? q.choices.filter((c) => c.correct).length : 1,
      slider: q.type === 'slider' ? { min: q.slider.min, max: q.slider.max, step: q.slider.step } : undefined,
    };
  }

  private remainingMs(): number {
    return this.phase === 'question' ? Math.max(this.deadline - Date.now(), 0) : 0;
  }

  private answeredCount(): number {
    return [...this.players.values()].filter((p) => p.answers[this.qIndex]).length;
  }

  private buildReveal(q: Question): RevealData {
    const shuffle = this.shuffles[this.qIndex];
    const recs = [...this.players.values()].map((p) => p.answers[this.qIndex]).filter((r): r is AnswerRecord => !!r);
    const data: RevealData = { counts: [], correct: [], answeredCount: recs.length };
    if (q.type === 'quiz' || q.type === 'truefalse' || q.type === 'poll') {
      const origCounts = q.choices.map(() => 0);
      for (const r of recs) if (r.answer.kind === 'choice') for (const i of r.answer.indices) origCounts[i]++;
      data.counts = shuffle.map((i) => origCounts[i]);
      data.correct = q.type === 'poll' ? [] : shuffle.map((orig, disp) => (q.choices[orig].correct ? disp : -1)).filter((d) => d >= 0);
    } else if (q.type === 'typeanswer') {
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
    } else if (q.type === 'slider') {
      data.sliderAnswer = q.slider.answer;
      data.sliderTolerance = q.slider.tolerance;
      data.sliderValues = recs.map((r) => (r.answer.kind === 'number' ? r.answer.value : NaN)).filter(Number.isFinite);
    } else if (q.type === 'order') {
      data.correctOrder = q.choices.map((c) => c.text);
      data.orderCorrectCount = recs.filter((r) => r.ev.correct).length;
    }
    return data;
  }

  hostView(): HostView {
    const showQuestion = this.phase === 'getready' || this.phase === 'question' || this.phase === 'reveal';
    return {
      pin: this.pin,
      phase: this.phase,
      quizTitle: this.quiz.title,
      questionIndex: this.qIndex,
      questionCount: this.questions.length,
      question: showQuestion ? this.publicQuestion() : undefined,
      remainingMs: this.remainingMs(),
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, score: p.score, connected: p.connected })),
      answeredCount: this.answeredCount(),
      reveal: this.phase === 'reveal' ? this.reveal : undefined,
      leaderboard: this.leaderboard(this.phase === 'podium' ? 10 : 5),
      locked: this.locked,
      options: this.options,
      reportId: this.reportId,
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
    const inQuestion = this.phase === 'getready' || this.phase === 'question';
    return {
      pin: this.pin,
      phase: this.phase,
      playerId: p.id,
      name: p.name,
      // Hide score changes until the reveal.
      score: p.score,
      rank,
      playerCount: this.players.size,
      questionIndex: this.qIndex,
      questionCount: this.questions.length,
      question: inQuestion || this.phase === 'reveal' ? this.publicQuestion() : undefined,
      remainingMs: this.remainingMs(),
      answered: !!p.answers[this.qIndex],
      result: this.phase === 'reveal' || this.phase === 'scoreboard' ? p.lastResult : undefined,
      showText: this.options.showTextOnDevices,
      ahead: aheadP && aheadP.score > p.score ? { name: aheadP.name, gap: aheadP.score - p.score } : undefined,
    };
  }

  broadcast(): void {
    if (this.hostConnected) this.io.toHost(this.hostView());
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
      quizId: this.quiz.id,
      quizTitle: this.quiz.title,
      playedAt: new Date().toISOString(),
      questions: this.questions.map((q) => ({ text: q.text, type: q.type })),
      players: this.sorted().map((p) => ({
        name: p.name,
        score: p.score,
        rank: ranks.get(p.id)!,
        answers: this.questions.map((q, i) => {
          const r = p.answers[i];
          return {
            answer: describeAnswer(q, r?.answer, q.type === 'order' ? this.shuffles[i] : undefined),
            correct: !!r?.ev.correct,
            points: r?.points ?? 0,
            timeMs: r ? r.elapsedMs : null,
          };
        }),
      })),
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

function validAnswerShape(q: Question, a: unknown): a is Answer {
  if (!a || typeof a !== 'object') return false;
  const o = a as Record<string, unknown>;
  const n = q.choices.length;
  const isIdx = (v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < n;
  switch (q.type) {
    case 'quiz':
    case 'truefalse':
    case 'poll':
      return o.kind === 'choice' && Array.isArray(o.indices) && o.indices.length <= n && o.indices.every(isIdx);
    case 'typeanswer':
      return o.kind === 'text' && typeof o.value === 'string' && o.value.length <= 100;
    case 'slider':
      return o.kind === 'number' && typeof o.value === 'number' && Number.isFinite(o.value);
    case 'order':
      return (
        o.kind === 'order' &&
        Array.isArray(o.order) &&
        o.order.length === n &&
        o.order.every(isIdx) &&
        new Set(o.order).size === n
      );
  }
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function shuffleNotIdentity(ids: number[]): number[] {
  if (ids.length < 2) return ids;
  for (let i = 0; i < 10; i++) {
    const s = shuffle(ids);
    if (s.some((v, j) => v !== j)) return s;
  }
  return [...ids].reverse();
}
