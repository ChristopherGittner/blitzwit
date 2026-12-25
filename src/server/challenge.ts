import { describeAnswer, evaluate, pointsFor } from '../shared/scoring.js';
import { makeShuffle, playableQuestion, randomId, toPublicQuestion, usesShuffle } from '../shared/quiz.js';
import { containsRude, maskRude } from '../shared/text.js';
import {
  AVATARS,
  isScored,
  LIVE_ONLY_TYPES,
  type Answer,
  type Challenge,
  type ChallengeFeedback,
  type ChallengeInfo,
  type ChallengeStep,
  type ChallengeSummary,
  type PublicQuestion,
  type Question,
  type Quiz,
  type Report,
  type User,
} from '../shared/types.js';
import { cleanName, shuffle, shuffleNotIdentity, validAnswerShape } from './game.js';
import { keyMatches } from './open.js';
import { canEdit, type Store } from './store.js';

/** Grace period for network latency when enforcing time limits. */
const GRACE_MS = 2500;
const MAX_CHALLENGE_PLAYERS = 2000;

export class ChallengeError extends Error {}

/**
 * Self-paced challenges: players open a link and play the quiz on their own until the deadline.
 * Time limits are enforced on the server: each question's clock starts when it is handed out.
 */
export class Challenges {
  private cache = new Map<string, Challenge>();
  /** Serialise mutations per challenge so concurrent answers don't overwrite each other. */
  private locks = new Map<string, Promise<unknown>>();

  constructor(private store: Store) {}

  private async load(id: string): Promise<Challenge> {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const c = this.store.getChallenge(id);
    if (!c) throw new ChallengeError('error.notFound');
    this.cache.set(id, c);
    return c;
  }

  private withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(id) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.locks.set(
      id,
      next.catch(() => undefined),
    );
    return next;
  }

  private async persist(c: Challenge): Promise<void> {
    this.store.saveChallenge(c);
    // Without an account the results belong to the presenter's browser, which fetches them (see openReport).
    if (!c.open) this.store.saveReport(toReport(c));
  }

  async create(quiz: Quiz, deadline: Date, opts: Partial<Challenge['options']>, ownerId: string | undefined, open?: Challenge['open']): Promise<Challenge> {
    // Buzzer rounds need a host to judge, so they are left out of self-paced challenges.
    const questions = quiz.questions.filter((q) => !LIVE_ONLY_TYPES.includes(q.type)).map(playableQuestion);
    const c: Challenge = {
      id: randomId(12),
      quiz: { ...quiz, questions },
      options: {
        shuffleAnswers: opts.shuffleAnswers === true,
        streakBonus: opts.streakBonus !== false,
        wordFilter: opts.wordFilter !== false,
      },
      createdAt: new Date().toISOString(),
      deadline: deadline.toISOString(),
      shuffles: questions.map((q) => makeShuffle(q, opts.shuffleAnswers === true, shuffle, shuffleNotIdentity)),
      players: [],
      ownerId,
      ...(open ? { open } : {}),
    };
    this.cache.set(c.id, c);
    await this.persist(c);
    this.store.stats.challengeCreated(questions, quiz.theme);
    return c;
  }

  async list(user: User): Promise<ChallengeSummary[]> {
    const all = this.store.listChallenges(user).filter((c) => !c.open);
    return all
      .map((c) => summary(this.cache.get(c.id) ?? c))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** Throws unless the user may manage this challenge. */
  async assertOwner(id: string, user: User): Promise<void> {
    const c = await this.load(id);
    if (!canEdit(user, c.ownerId)) throw new ChallengeError('error.forbidden');
  }

  async remove(id: string, user: User): Promise<void> {
    await this.assertOwner(id, user);
    this.cache.delete(id);
    this.store.deleteChallenge(id);
    this.store.deleteReport(id);
  }

  async close(id: string, user: User): Promise<void> {
    await this.assertOwner(id, user);
    await this.withLock(id, async () => {
      const c = await this.load(id);
      c.deadline = new Date().toISOString();
      await this.persist(c);
    });
  }

  // ---------- started without an account: managed with a key instead of a user ----------

  private async openChallenge(id: string, key: string): Promise<Challenge> {
    const c = await this.load(id);
    if (!c.open || !keyMatches(key, c.open.keyHash)) throw new ChallengeError('error.notFound');
    return c;
  }

  async openStatus(id: string, key: string): Promise<ChallengeSummary | undefined> {
    try {
      return summary(await this.openChallenge(id, key));
    } catch {
      return undefined;
    }
  }

  async openReport(id: string, key: string): Promise<Report> {
    return toReport(await this.openChallenge(id, key));
  }

  async openClose(id: string, key: string): Promise<void> {
    await this.openChallenge(id, key);
    await this.withLock(id, async () => {
      const c = await this.load(id);
      c.deadline = new Date().toISOString();
      await this.persist(c);
    });
  }

  async openRemove(id: string, key: string): Promise<void> {
    await this.openChallenge(id, key);
    this.dropOpen(id);
  }

  /** Deletes an account-less challenge, whoever asks. */
  dropOpen(id: string): void {
    this.cache.delete(id);
    this.store.deleteChallenge(id);
  }

  async info(id: string): Promise<ChallengeInfo> {
    const c = await this.load(id);
    return {
      id: c.id,
      title: c.quiz.title,
      description: c.quiz.description,
      theme: c.quiz.theme,
      questionCount: c.quiz.questions.length,
      deadline: c.deadline,
      open: isOpen(c),
    };
  }

  join(id: string, rawName: unknown, avatar: unknown): Promise<{ token: string; name: string }> {
    return this.withLock(id, async () => {
      const c = await this.load(id);
      if (!isOpen(c)) throw new ChallengeError('error.challengeClosed');
      if (c.players.length >= MAX_CHALLENGE_PLAYERS) throw new ChallengeError('error.full');
      const name = cleanName(rawName);
      if (!name) throw new ChallengeError('error.nameRequired');
      if (c.options.wordFilter && containsRude(name)) throw new ChallengeError('error.nameRude');
      if (c.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new ChallengeError('error.nameTaken');
      const token = randomId(24);
      c.players.push({
        id: randomId(10),
        token,
        name,
        avatar: typeof avatar === 'string' && AVATARS.includes(avatar) ? avatar : AVATARS[c.players.length % AVATARS.length],
        score: 0,
        streak: 0,
        current: 0,
        answers: [],
        finished: false,
      });
      await this.persist(c);
      this.store.stats.add('challenge.players');
      return { token, name };
    });
  }

  private player(c: Challenge, token: unknown) {
    const p = c.players.find((x) => x.token === token);
    if (!p) throw new ChallengeError('error.notInGame');
    return p;
  }

  /** Current step for a player. Starts the question's clock. */
  step(id: string, token: unknown): Promise<ChallengeStep> {
    return this.withLock(id, async () => {
      const c = await this.load(id);
      const p = this.player(c, token);
      const total = c.quiz.questions.length;
      let changed = false;
      // Skip questions whose time ran out (e.g. the player closed the tab).
      while (!p.finished && p.startedAt && Date.now() > p.startedAt + limitMs(c.quiz.questions[p.current]) + GRACE_MS) {
        this.record(c, p, undefined, 0);
        changed = true;
      }
      if (!p.finished && !isOpen(c)) {
        p.finished = true;
        changed = true;
      }
      if (!p.finished && !p.startedAt) {
        p.startedAt = Date.now();
        changed = true;
      }
      if (changed) await this.persist(c);
      if (p.finished) {
        const ranked = rank(c);
        return {
          done: true,
          index: total,
          total,
          score: p.score,
          remainingMs: 0,
          rank: ranked.get(p.id),
          playerCount: c.players.length,
        };
      }
      const q = c.quiz.questions[p.current];
      return {
        done: false,
        index: p.current,
        total,
        score: p.score,
        question: publicQuestion(q, c.shuffles[p.current]),
        remainingMs: q.type === 'slide' ? 0 : Math.max(p.startedAt! + limitMs(q) - Date.now(), 0),
      };
    });
  }

  answer(id: string, token: unknown, index: unknown, raw: unknown): Promise<ChallengeFeedback> {
    return this.withLock(id, async () => {
      const c = await this.load(id);
      const p = this.player(c, token);
      if (p.finished || index !== p.current || !p.startedAt) throw new ChallengeError('error.tooLate');
      const q = c.quiz.questions[p.current];
      const shuffleMap = c.shuffles[p.current];
      const elapsed = Date.now() - p.startedAt;
      if (q.type === 'slide') {
        this.record(c, p, undefined, elapsed);
        await this.persist(c);
        return { correct: false, neutral: true, points: 0, score: p.score, streak: p.streak };
      }
      if (elapsed > limitMs(q) + GRACE_MS) {
        this.record(c, p, undefined, elapsed);
        await this.persist(c);
        throw new ChallengeError('error.tooLate');
      }
      if (!validAnswerShape(q, raw)) throw new ChallengeError('error.badAnswer');
      let a: Answer = raw;
      if (a.kind === 'choice') a = { kind: 'choice', indices: [...new Set(a.indices.map((i) => shuffleMap[i]))] };
      if (c.options.wordFilter && a.kind === 'text') a = { kind: 'text', value: maskRude(a.value) };
      if (c.options.wordFilter && a.kind === 'ideas') a = { kind: 'ideas', values: a.values.map(maskRude) };
      const fb = this.record(c, p, a, Math.min(elapsed, limitMs(q)));
      await this.persist(c);
      return fb;
    });
  }

  private record(c: Challenge, p: Challenge['players'][number], a: Answer | undefined, elapsed: number): ChallengeFeedback {
    const q = c.quiz.questions[p.current];
    const shuffleMap = c.shuffles[p.current];
    const ev = a ? evaluate(q, a, usesShuffle(q) ? shuffleMap : undefined) : { correct: false, quality: 0, neutral: !isScored(q.type) };
    let points = 0;
    if (isScored(q.type)) {
      if (ev.correct) {
        p.streak++;
        points = pointsFor(q, ev, elapsed, p.streak, c.options.streakBonus);
        p.score += points;
      } else p.streak = 0;
    }
    p.answers[p.current] = {
      answer: describeAnswer(q, a, usesShuffle(q) ? shuffleMap : undefined),
      correct: ev.correct,
      points,
      timeMs: a ? elapsed : null,
    };
    p.current++;
    p.startedAt = undefined;
    if (p.current >= c.quiz.questions.length) p.finished = true;
    return {
      correct: ev.correct,
      neutral: !isScored(q.type),
      points,
      score: p.score,
      streak: p.streak,
      solution: solution(q),
    };
  }
}

function limitMs(q: Question): number {
  return q.type === 'slide' ? Number.POSITIVE_INFINITY : q.timeLimit * 1000;
}

function isOpen(c: Challenge): boolean {
  return Date.now() < Date.parse(c.deadline);
}

function rank(c: Challenge): Map<string, number> {
  const sorted = [...c.players].sort((a, b) => b.score - a.score);
  const m = new Map<string, number>();
  let r = 0;
  let last = Number.NaN;
  sorted.forEach((p, i) => {
    if (p.score !== last) r = i + 1;
    last = p.score;
    m.set(p.id, r);
  });
  return m;
}

function solution(q: Question): string | undefined {
  switch (q.type) {
    case 'quiz':
    case 'truefalse':
    case 'oddone':
    case 'audio':
      return q.choices.filter((c) => c.correct).map((c) => c.text).join(' + ');
    case 'estimate':
      return `${q.estimate.answer}${q.estimate.unit ? ` ${q.estimate.unit}` : ''}`;
    case 'match':
      return q.choices.map((c) => `${c.text} = ${c.match ?? ''}`).join(', ');
    case 'groups':
      return q.groups.map((g, i) => `${g}: ${q.choices.filter((c) => c.group === i).map((c) => c.text).join(', ')}`).join(' · ');
    case 'typeanswer':
      return q.accepted.join(' / ');
    case 'slider':
      return String(q.slider.answer);
    case 'order':
      return q.choices.map((c) => c.text).join(' > ');
    default:
      return undefined;
  }
}

export function publicQuestion(q: Question, shuffleMap: number[]): PublicQuestion {
  return toPublicQuestion(q, shuffleMap);
}

const summary = (c: Challenge): ChallengeSummary => ({
  id: c.id,
  quizTitle: c.quiz.title,
  createdAt: c.createdAt,
  deadline: c.deadline,
  playerCount: c.players.length,
  finishedCount: c.players.filter((p) => p.finished).length,
  open: isOpen(c),
});

export function toReport(c: Challenge): Report {
  const ranks = rank(c);
  return {
    id: c.id,
    kind: 'challenge',
    ownerId: c.ownerId,
    quizId: c.quiz.id,
    quizTitle: c.quiz.title,
    playedAt: c.createdAt,
    deadline: c.deadline,
    questions: c.quiz.questions.map((q) => ({ text: q.text, type: q.type })),
    players: [...c.players]
      .sort((a, b) => b.score - a.score)
      .map((p) => ({
        name: p.name,
        score: p.score,
        rank: ranks.get(p.id)!,
        finished: p.finished,
        answers: c.quiz.questions.map((_, i) => p.answers[i] ?? { answer: '', correct: false, points: 0, timeMs: null }),
      })),
  };
}
