import type { Answer, Question } from './types.js';

export const BASE_POINTS = 1000;
export const STREAK_STEP = 100;
export const STREAK_MAX = 500;

/** Lowercase, trim, strip accents and collapse whitespace. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .toLowerCase()
    // Letters that are not "base + accent". Without ı, Turkish answers in capitals would never match.
    .replace(/[ıłøđ]/g, (c) => ({ ı: 'i', ł: 'l', ø: 'o', đ: 'd' })[c]!)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface Evaluation {
  correct: boolean;
  /** 0..1: how good the answer was (1 = perfect). Used for slider closeness. */
  quality: number;
  neutral: boolean;
}

/**
 * Evaluate an answer. For order questions, `shuffle` maps displayed index -> original index.
 */
export function evaluate(q: Question, a: Answer, shuffle?: number[]): Evaluation {
  switch (q.type) {
    case 'poll':
    case 'scale':
    case 'nps':
    case 'droppin':
    case 'wordcloud':
    case 'openended':
    case 'brainstorm':
    case 'slide':
      return { correct: false, quality: 0, neutral: true };
    case 'pin': {
      if (a.kind !== 'point') return wrong();
      const { x, y, r, aspect = 1 } = q.pinArea;
      // r is relative to the width; in height units the same radius is r * width / height.
      const d = Math.hypot((a.x - x) / r, (a.y - y) / (r * aspect));
      return d <= 1 ? right(1) : wrong();
    }
    case 'buzzer':
      // Judged by the host in the game.
      return a.kind === 'buzz' && a.correct ? right(1) : wrong();
    case 'estimate': {
      if (a.kind !== 'number' || !Number.isFinite(a.value)) return wrong();
      const { answer, margin } = q.estimate;
      const dist = Math.abs(a.value - answer);
      if (dist > margin) return wrong();
      // Spot on = full points, at the edge of the margin = 10 %.
      return right(1 - (dist / margin) * 0.9);
    }
    case 'match': {
      if (a.kind !== 'pairs' || a.pairs.length !== q.choices.length) return wrong();
      const ok = a.pairs.every((disp, left) => (shuffle ? shuffle[disp] : disp) === left);
      return ok ? right(1) : wrong();
    }
    case 'groups': {
      if (a.kind !== 'groups' || a.groups.length !== q.choices.length) return wrong();
      const ok = a.groups.every((g, disp) => q.choices[shuffle ? shuffle[disp] : disp]?.group === g);
      return ok ? right(1) : wrong();
    }
    case 'quiz':
    case 'truefalse':
    case 'oddone':
    case 'audio': {
      if (a.kind !== 'choice' || a.indices.length === 0) return wrong();
      const correctSet = new Set(q.choices.map((c, i) => (c.correct ? i : -1)).filter((i) => i >= 0));
      // Multi-select: every pick must be correct; at least one pick needed.
      const ok = a.indices.every((i) => correctSet.has(i));
      return ok ? right(1) : wrong();
    }
    case 'typeanswer': {
      if (a.kind !== 'text') return wrong();
      const v = normalizeText(a.value);
      const ok = v.length > 0 && q.accepted.some((acc) => normalizeText(acc) === v);
      return ok ? right(1) : wrong();
    }
    case 'slider': {
      if (a.kind !== 'number' || !Number.isFinite(a.value)) return wrong();
      const { answer, tolerance, min, max } = q.slider;
      const dist = Math.abs(a.value - answer);
      if (dist > tolerance) return wrong();
      const range = Math.max(tolerance, (max - min) * 0.0001, 1e-9);
      // Exact = 1, edge of tolerance = 0.5.
      const quality = tolerance === 0 ? 1 : 1 - (dist / range) * 0.5;
      return right(quality);
    }
    case 'order': {
      if (a.kind !== 'order' || a.order.length !== q.choices.length) return wrong();
      const mapped = a.order.map((displayIdx) => (shuffle ? shuffle[displayIdx] : displayIdx));
      const ok = mapped.every((orig, pos) => orig === pos);
      return ok ? right(1) : wrong();
    }
  }
}

function right(quality: number): Evaluation {
  return { correct: true, quality, neutral: false };
}
function wrong(): Evaluation {
  return { correct: false, quality: 0, neutral: false };
}

/**
 * Points for a correct answer: full points for an instant answer, half for one at the buzzer.
 */
export function pointsFor(
  q: Question,
  ev: Evaluation,
  elapsedMs: number,
  streak: number,
  streakBonus: boolean,
): number {
  if (!ev.correct || q.points === 0) return 0;
  const limitMs = q.timeLimit * 1000;
  const t = Math.min(Math.max(elapsedMs / limitMs, 0), 1);
  const base = BASE_POINTS * q.points * (1 - t / 2) * ev.quality;
  const bonus = streakBonus ? Math.min(Math.max(streak - 1, 0) * STREAK_STEP, STREAK_MAX) : 0;
  return Math.round(base + bonus);
}

/** Describe an answer for reports. */
export function describeAnswer(q: Question, a: Answer | undefined, shuffle?: number[]): string {
  if (!a) return '';
  switch (a.kind) {
    case 'choice':
      return a.indices.map((i) => q.choices[i]?.text ?? '?').join(' + ');
    case 'text':
      return a.value;
    case 'number':
      return String(a.value);
    case 'order':
      return a.order.map((d) => q.choices[shuffle ? shuffle[d] : d]?.text ?? '?').join(' > ');
    case 'point':
      return `(${Math.round(a.x * 100)}%, ${Math.round(a.y * 100)}%)`;
    case 'ideas':
      return a.values.join(' | ');
    case 'buzz':
      return a.correct ? '🔔 ✔' : '🔔 ✖';
    case 'pairs':
      return a.pairs.map((disp, left) => `${q.choices[left]?.text ?? '?'} = ${q.choices[shuffle ? shuffle[disp] : disp]?.match ?? '?'}`).join(', ');
    case 'groups':
      return a.groups.map((g, disp) => `${q.choices[shuffle ? shuffle[disp] : disp]?.text ?? '?'} → ${q.groups[g] ?? '?'}`).join(', ');
  }
}
