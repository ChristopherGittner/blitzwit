import type { Lang } from '../shared/langs.js';
import { normalizeText } from '../shared/scoring.js';
import type { Answer, HostView, PowerUp, Question } from '../shared/types.js';
import { BOT_TEXTS } from './botTexts.js';
import { MAX_VOTES, NAME_MAX, shuffle, shuffleNotIdentity, type Game } from './game.js';
import { randomNickname } from './nicknames.js';

export const BOT_COUNT = 10;
/** Bots answer after at least this long, and at most BOT_SPREAD_MS later. */
const BOT_MIN_MS = 1500;
const BOT_SPREAD_MS = 12_000;

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

interface Bot {
  id: string;
  /** Chance to know an answer. */
  skill: number;
}

/** The players of a test game. They use the same calls as real players, so the game treats them like everyone else. */
export class Bots {
  private bots: Bot[] = [];
  private toJoin = BOT_COUNT;
  private timers = new Set<NodeJS.Timeout>();
  private step = 'lobby';

  constructor(
    private game: Game,
    private lang: Lang,
  ) {
    // One after the other, so the lobby fills up like it does with people.
    for (let i = 1; i <= BOT_COUNT; i++) this.later(i * 300, () => this.join());
  }

  /** Call whenever the game changed. */
  update(view: HostView): void {
    const buzzedBy = view.buzz?.playerId ?? '';
    const step = view.phase === 'lobby' ? 'lobby' : `${view.phase} ${view.questionIndex} ${buzzedBy}`;
    if (step === this.step) return;
    this.step = step;
    this.stop();
    // The host started before everyone was in.
    while (this.toJoin > 0) this.join();
    if (view.phase === 'question') this.play(this.game.questions[view.questionIndex], view.questionIndex, !!buzzedBy);
    if (view.phase === 'vote') for (const b of this.bots) this.later(between(BOT_MIN_MS, 8000), () => this.vote(b));
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private join(): void {
    if (this.toJoin <= 0) return;
    this.toJoin--;
    // A name can be taken already.
    for (let i = 0; i < 20; i++) {
      const res = this.game.join({ name: randomNickname().slice(0, NAME_MAX) });
      if (res.ok) {
        this.bots.push({ id: res.playerId, skill: between(0.35, 0.95) });
        return;
      }
      if (res.error !== 'error.nameTaken') return;
    }
  }

  private play(q: Question, index: number, buzzed: boolean): void {
    if (q.type === 'slide') return;
    if (q.type === 'buzzer') {
      // One bot at a time and not too fast, so people can get in first. After a wrong answer the next one tries.
      if (!buzzed) this.later(between(4000, 8000), () => shuffle(this.bots).some((b) => this.game.buzz(b.id, index).ok));
      return;
    }
    const latest = Math.max(q.timeLimit * 1000 - 500, BOT_MIN_MS);
    for (const b of this.bots) {
      this.later(between(BOT_MIN_MS, Math.min(latest, BOT_MIN_MS + BOT_SPREAD_MS)), () => {
        // Refused when power-ups are off or used up.
        if (Math.random() < 0.25) this.game.usePower(b.id, pick<PowerUp>(['double', 'freeze']));
        this.game.answer(b.id, index, botAnswer(q, this.game.shuffleOf(index), Math.random() < b.skill, this.lang));
      });
    }
  }

  private vote(b: Bot): void {
    const ideas = this.game.playerView(b.id)?.voteIdeas ?? [];
    if (!ideas.length) return;
    const n = Math.min(ideas.length, 1 + Math.floor(Math.random() * MAX_VOTES));
    this.game.vote(b.id, shuffle(ideas).slice(0, n).map((i) => i.id));
  }
}

/** A right or a believable wrong answer, as a player's device would send it. `order` maps display index -> original index. */
export function botAnswer(q: Question, order: number[], right: boolean, lang: Lang): Answer {
  const texts = BOT_TEXTS[lang];
  /** Where each original item is shown. */
  const shownAt = order.map((_, orig) => order.indexOf(orig));
  switch (q.type) {
    case 'quiz':
    case 'truefalse':
    case 'poll':
    case 'oddone':
    case 'audio': {
      const correct = shownAt.filter((_, orig) => q.choices[orig].correct);
      const others = shownAt.filter((_, orig) => !q.choices[orig].correct);
      if (q.type !== 'poll' && right) return { kind: 'choice', indices: correct };
      return { kind: 'choice', indices: [pick(q.type !== 'poll' && others.length ? others : shownAt)] };
    }
    case 'typeanswer':
      return { kind: 'text', value: right ? pick(q.accepted) : typo(pick(q.accepted), q.accepted) };
    case 'slider': {
      const { min, max, step, answer, tolerance } = q.slider;
      const v = right ? answer + between(-1, 1) * tolerance : between(min, max);
      const onStep = clamp(min + Math.round((v - min) / (step || 1)) * (step || 1), min, max);
      // Rounding to a step can leave a narrow tolerance.
      const value = right && Math.abs(onStep - answer) > tolerance ? answer : onStep;
      return { kind: 'number', value: Number(value.toFixed(6)) };
    }
    case 'estimate': {
      const { answer, margin } = q.estimate;
      const off = margin * (right ? between(0, 0.95) : between(1.1, 4));
      const sign = pick([-1, 1]);
      // Whole numbers where they are precise enough, like people would guess.
      if (Number.isInteger(answer) && margin >= 2) return { kind: 'number', value: answer + sign * (right ? Math.floor(off) : Math.ceil(off)) };
      return { kind: 'number', value: Number((answer + sign * off).toFixed(clamp(2 - Math.floor(Math.log10(margin)), 0, 6))) };
    }
    case 'order':
      return { kind: 'order', order: right ? shownAt : shuffle(shownAt) };
    case 'match':
      return { kind: 'pairs', pairs: right ? shownAt : shuffleNotIdentity(shownAt) };
    case 'groups': {
      const groups = order.map((orig) => q.choices[orig].group ?? 0);
      if (!right) {
        const i = Math.floor(Math.random() * groups.length);
        groups[i] = (groups[i] + 1) % q.groups.length;
      }
      return { kind: 'groups', groups };
    }
    case 'pin': {
      const { x, y, r, aspect = 1 } = q.pinArea;
      if (!right) return { kind: 'point', x: Math.random(), y: Math.random() };
      const angle = between(0, 2 * Math.PI);
      const d = r * 0.95 * Math.sqrt(Math.random());
      return { kind: 'point', x: clamp(x + d * Math.cos(angle), 0, 1), y: clamp(y + d * aspect * Math.sin(angle), 0, 1) };
    }
    case 'droppin':
      return { kind: 'point', x: between(0.1, 0.9), y: between(0.1, 0.9) };
    case 'scale':
      return { kind: 'number', value: skewed(1, q.scale.steps) };
    case 'nps':
      return { kind: 'number', value: skewed(0, 10) };
    case 'wordcloud':
      // The first words come more often, so the cloud gets different sizes.
      return { kind: 'text', value: texts.words[Math.floor(Math.random() ** 2 * texts.words.length)] };
    case 'openended':
      return { kind: 'text', value: pick(texts.opinions) };
    case 'brainstorm':
      return { kind: 'ideas', values: shuffle(texts.ideas).slice(0, 1 + Math.floor(Math.random() * q.maxIdeas)) };
    case 'buzzer':
    case 'slide':
      throw new Error(`No answer to send for ${q.type}`);
  }
}

/** Mostly the upper half of a scale. */
const skewed = (lo: number, hi: number) => lo + Math.floor(Math.sqrt(Math.random()) * (hi - lo + 1));

/** The word with one letter missing, but never another accepted answer. */
function typo(word: string, accepted: string[]): string {
  const letters = [...word];
  const ok = new Set(accepted.map(normalizeText));
  const tries = shuffle(letters.map((_, i) => i)).map((i) => letters.filter((_, j) => j !== i).join('').trim());
  return tries.find((t) => normalizeText(t) && !ok.has(normalizeText(t))) ?? '???';
}
