import {
  CHOICE_TYPES,
  IMAGE_TYPES,
  isScored,
  QUESTION_TYPES,
  SHUFFLED_TYPES,
  THEMES,
  type Choice,
  type MediaClip,
  type PublicQuestion,
  type Question,
  type QuestionType,
  type Quiz,
  type ThemeId,
} from './types.js';

export const TIME_LIMITS = [5, 10, 20, 30, 45, 60, 90, 120, 240];
export const MAX_CHOICES = 6;
/** Sort-into-groups questions may have more items than answer tiles. */
export const MAX_ITEMS = 8;
export const maxChoices = (type: QuestionType) => (type === 'groups' ? MAX_ITEMS : MAX_CHOICES);
export const MAX_QUESTIONS = 200;

export function randomId(len = 10): string {
  const alphabet = 'abcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}

export function newQuestion(type: QuestionType = 'quiz'): Question {
  const base: Question = {
    id: randomId(),
    type,
    text: '',
    timeLimit: 20,
    points: 1,
    choices: [],
    accepted: [],
    slider: { min: 0, max: 100, step: 1, answer: 50, tolerance: 0 },
    scale: { steps: 5, minLabel: '', maxLabel: '' },
    pinArea: { x: 0.5, y: 0.5, r: 0.1 },
    maxIdeas: 2,
    estimate: { answer: 100, margin: 10, unit: '' },
    groups: [],
  };
  return withTypeDefaults(base, type);
}

/** Switch a question to another type, keeping what fits. */
export function withTypeDefaults(q: Question, type: QuestionType): Question {
  const next: Question = { ...q, type };
  if (type === 'truefalse') {
    const firstCorrect = q.type === 'truefalse' ? q.choices[0]?.correct ?? true : true;
    next.choices = [
      { text: 'true', correct: firstCorrect },
      { text: 'false', correct: !firstCorrect },
    ];
  } else if (type === 'quiz' || type === 'poll' || type === 'order' || type === 'audio') {
    const keep = (q.type === 'truefalse' ? [] : q.choices).slice(0, MAX_CHOICES);
    const choices = keep.length >= 2 ? keep : [...keep, ...emptyChoices(4 - keep.length)];
    next.choices = choices.map((c, i) => ({
      ...c,
      correct: type === 'quiz' || type === 'audio' ? c.correct || (i === 0 && !choices.some((x) => x.correct)) : type === 'order',
    }));
  } else if (type === 'oddone') {
    const keep = (q.type === 'truefalse' ? [] : q.choices).slice(0, MAX_CHOICES);
    const choices = keep.length >= 3 ? keep : [...keep, ...emptyChoices(4 - keep.length)];
    const odd = Math.max(choices.findIndex((c) => c.correct), 0);
    next.choices = choices.map((c, i) => ({ ...c, correct: i === odd }));
  } else if (type === 'match') {
    const keep = (q.type === 'truefalse' ? [] : q.choices).slice(0, MAX_CHOICES);
    const choices = keep.length >= 3 ? keep : [...keep, ...emptyChoices(3 - keep.length)];
    next.choices = choices.map((c) => ({ ...c, correct: true, match: c.match ?? '' }));
  } else if (type === 'groups') {
    if (next.groups.length < 2) next.groups = ['', ''];
    const keep = q.type === 'truefalse' ? [] : q.choices;
    const choices = keep.length >= 4 ? keep : [...keep, ...emptyChoices(4 - keep.length)];
    next.choices = choices.map((c, i) => ({ ...c, correct: true, group: Math.min(c.group ?? i % 2, next.groups.length - 1) }));
  }
  if (type === 'buzzer') {
    if (next.accepted.length === 0) next.accepted = [''];
    if (next.timeLimit < 30) next.timeLimit = 30;
  }
  if (type === 'typeanswer' && next.accepted.length === 0) next.accepted = [''];
  if (!isScored(type)) next.points = 0;
  else if (!isScored(q.type) && next.points === 0) next.points = 1;
  if ((type === 'openended' || type === 'brainstorm') && next.timeLimit < 60) next.timeLimit = 60;
  return next;
}

function emptyChoices(n: number): Choice[] {
  return Array.from({ length: Math.max(n, 0) }, () => ({ text: '', correct: false }));
}

const str = (v: unknown, max: number, fallback = ''): string =>
  typeof v === 'string' ? v.slice(0, max) : fallback;
/** Media URLs: own uploads/samples or http(s) only; anything else (javascript:, data:, CSS tricks) is dropped. */
export const safeMediaUrl = (v: unknown): string | undefined => {
  const u = str(v, 500).trim();
  return /^(\/uploads\/|\/samples\/|\/local\/|https?:\/\/)[^\s"'()<>\\]*$/i.test(u) ? u : undefined;
};
const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** Validate and clean untrusted quiz input. Throws on fatal problems. */
export function sanitizeQuiz(input: unknown, existing?: Quiz): Quiz {
  if (!input || typeof input !== 'object') throw new Error('Quiz must be an object');
  const o = input as Record<string, unknown>;
  const now = new Date().toISOString();
  const rawQs = Array.isArray(o.questions) ? o.questions.slice(0, MAX_QUESTIONS) : [];
  return {
    id: existing?.id ?? randomId(),
    title: str(o.title, 120).trim() || 'Untitled quiz',
    description: str(o.description, 500),
    cover: safeMediaUrl(o.cover),
    theme: THEMES.includes(o.theme as ThemeId) ? (o.theme as ThemeId) : 'lagoon',
    questions: rawQs.map(sanitizeQuestion),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export function sanitizeQuestion(input: unknown): Question {
  const o = obj(input);
  const type: QuestionType = QUESTION_TYPES.includes(o.type as QuestionType) ? (o.type as QuestionType) : 'quiz';
  const rawChoices = Array.isArray(o.choices) ? o.choices.slice(0, maxChoices(type)) : [];
  const groups = (Array.isArray(o.groups) ? o.groups : []).slice(0, 3).map((g) => str(g, 40));
  const choices: Choice[] = rawChoices.map((c) => {
    const co = obj(c);
    const choice: Choice = { text: str(co.text, 120), correct: co.correct === true, image: safeMediaUrl(co.image) };
    if (type === 'match') choice.match = str(co.match, 120);
    if (type === 'groups') choice.group = clamp(Math.round(num(co.group, 0)), 0, Math.max(groups.length - 1, 0));
    return choice;
  });
  const est = obj(o.estimate);
  const estAnswer = num(est.answer, 0);
  const s = obj(o.slider);
  const min = num(s.min, 0);
  const max = Math.max(num(s.max, 100), min + 1);
  const sc = obj(o.scale);
  const pa = obj(o.pinArea);
  const v = obj(o.video);
  const videoUrl = str(v.url, 500).trim();
  const points = o.points === 0 || o.points === 2 ? o.points : 1;
  const q: Question = {
    id: str(o.id, 40) || randomId(),
    type,
    text: str(o.text, 300),
    body: str(o.body, 1000) || undefined,
    image: safeMediaUrl(o.image),
    imageEffect: o.imageEffect === 'reveal' ? 'reveal' : 'none',
    video: safeMediaUrl(videoUrl) && /^https?:\/\//i.test(videoUrl)
      ? { url: videoUrl, start: clamp(Math.round(num(v.start, 0)), 0, 86400), end: clamp(Math.round(num(v.end, 0)), 0, 86400) }
      : undefined,
    timeLimit: clamp(Math.round(num(o.timeLimit, 20)), 5, 240),
    points: isScored(type) ? points : 0,
    choices,
    accepted: (Array.isArray(o.accepted) ? o.accepted : []).slice(0, 10).map((a) => str(a, 60)),
    slider: {
      min,
      max,
      step: Math.max(num(s.step, 1), 0.0001),
      answer: clamp(num(s.answer, min), min, max),
      tolerance: Math.max(num(s.tolerance, 0), 0),
    },
    scale: {
      steps: clamp(Math.round(num(sc.steps, 5)), 2, 10),
      minLabel: str(sc.minLabel, 40),
      maxLabel: str(sc.maxLabel, 40),
    },
    pinArea: {
      x: clamp(num(pa.x, 0.5), 0, 1),
      y: clamp(num(pa.y, 0.5), 0, 1),
      r: clamp(num(pa.r, 0.1), 0.02, 0.5),
      ...(typeof pa.aspect === 'number' && Number.isFinite(pa.aspect) ? { aspect: clamp(pa.aspect, 0.1, 10) } : {}),
    },
    maxIdeas: clamp(Math.round(num(o.maxIdeas, 2)), 1, 3),
    estimate: {
      answer: estAnswer,
      margin: num(est.margin, 0) > 0 ? num(est.margin, 0) : Math.max(Math.abs(estAnswer) * 0.1, 1),
      unit: str(est.unit, 20),
    },
    groups,
    audio: sanitizeClip(o.audio),
  };
  if (type === 'truefalse' && q.choices.length !== 2) return withTypeDefaults(q, 'truefalse');
  if (type === 'groups' && q.groups.length < 2) return withTypeDefaults(q, 'groups');
  return q;
}

function sanitizeClip(v: unknown): MediaClip | undefined {
  const o = obj(v);
  const url = safeMediaUrl(o.url);
  if (!url) return undefined;
  return { url, start: clamp(Math.round(num(o.start, 0)), 0, 86400), end: clamp(Math.round(num(o.end, 0)), 0, 86400) };
}

/** Returns a list of problems that prevent hosting (empty = ok). Keys are i18n keys. */
export function validateForPlay(quiz: Quiz): { index: number; problem: string }[] {
  const problems: { index: number; problem: string }[] = [];
  if (quiz.questions.length === 0) problems.push({ index: -1, problem: 'problem.noQuestions' });
  quiz.questions.forEach((q, index) => {
    if (!q.text.trim() && !q.image) problems.push({ index, problem: 'problem.noText' });
    if (IMAGE_TYPES.includes(q.type) && !q.image) problems.push({ index, problem: 'problem.needsImage' });
    const filled = q.choices.filter((c) => c.text.trim() || c.image);
    switch (q.type) {
      case 'quiz':
        if (filled.length < 2) problems.push({ index, problem: 'problem.twoAnswers' });
        if (!q.choices.some((c) => c.correct && (c.text.trim() || c.image))) problems.push({ index, problem: 'problem.noCorrect' });
        break;
      case 'poll':
      case 'order':
        if (filled.length < 2) problems.push({ index, problem: 'problem.twoAnswers' });
        break;
      case 'audio':
        if (!q.audio) problems.push({ index, problem: 'problem.needsAudio' });
        if (filled.length < 2) problems.push({ index, problem: 'problem.twoAnswers' });
        if (!q.choices.some((c) => c.correct && (c.text.trim() || c.image))) problems.push({ index, problem: 'problem.noCorrect' });
        break;
      case 'oddone':
        if (filled.length < 3) problems.push({ index, problem: 'problem.threeAnswers' });
        if (q.choices.filter((c) => c.correct && (c.text.trim() || c.image)).length !== 1) problems.push({ index, problem: 'problem.oneOdd' });
        break;
      case 'match':
        if (q.choices.filter((c) => c.text.trim() && c.match?.trim()).length < 2) problems.push({ index, problem: 'problem.pairs' });
        break;
      case 'groups':
        if (q.groups.filter((g) => g.trim()).length < q.groups.length) problems.push({ index, problem: 'problem.groupNames' });
        if (filled.length < 2) problems.push({ index, problem: 'problem.twoItems' });
        break;
      case 'typeanswer':
        if (!q.accepted.some((a) => a.trim())) problems.push({ index, problem: 'problem.noAccepted' });
        break;
      case 'slider':
        if (q.slider.max <= q.slider.min) problems.push({ index, problem: 'problem.sliderRange' });
        break;
    }
  });
  return problems;
}

/** Drop empty choices before playing. */
export function playableQuestion(q: Question): Question {
  if (q.type === 'truefalse') return q;
  return {
    ...q,
    choices: q.choices.filter((c) => (q.type === 'match' ? c.text.trim() && c.match?.trim() : c.text.trim() || c.image)),
    accepted: q.accepted.filter((a) => a.trim()),
  };
}

/** How a question's answer options are shuffled for one game or challenge. */
export function makeShuffle(q: Question, shuffleAnswers: boolean, shuffle: <T>(a: T[]) => T[], shuffleNotIdentity: (a: number[]) => number[]): number[] {
  const ids = q.choices.map((_, i) => i);
  if (q.type === 'order' || q.type === 'match') return shuffleNotIdentity(ids);
  if (q.type === 'groups' || q.type === 'oddone') return shuffle(ids);
  if ((q.type === 'quiz' || q.type === 'audio') && shuffleAnswers) return shuffle(ids);
  return ids;
}

/** The question as players see it: no correct answers, options in display order. */
export function toPublicQuestion(q: Question, shuffleMap: number[]): PublicQuestion {
  const isMatch = q.type === 'match';
  return {
    type: q.type,
    text: q.text,
    body: q.body,
    image: q.image,
    imageEffect: q.imageEffect,
    video: q.video,
    timeLimit: q.timeLimit,
    points: q.points,
    // match: the left column stays in order, the right column (matches) is shuffled.
    choices: isMatch ? q.choices.map((c) => c.text) : shuffleMap.map((i) => q.choices[i].text),
    choiceImages: isMatch ? q.choices.map(() => undefined) : shuffleMap.map((i) => q.choices[i].image),
    correctCount: q.type === 'quiz' || q.type === 'audio' ? q.choices.filter((c) => c.correct).length : 1,
    slider: q.type === 'slider' ? { min: q.slider.min, max: q.slider.max, step: q.slider.step } : undefined,
    scale: q.type === 'scale' ? q.scale : undefined,
    maxIdeas: q.type === 'brainstorm' ? q.maxIdeas : undefined,
    matches: isMatch ? shuffleMap.map((i) => q.choices[i].match ?? '') : undefined,
    groups: q.type === 'groups' ? q.groups : undefined,
    unit: q.type === 'estimate' ? q.estimate.unit : undefined,
    audio: q.type === 'audio' ? q.audio : undefined,
  };
}

export const usesShuffle = (q: Question) => SHUFFLED_TYPES.includes(q.type);
export const isChoiceType = (q: { type: QuestionType }) => CHOICE_TYPES.includes(q.type);

/** Extract a YouTube video id, or undefined for other URLs. */
export function youtubeId(url: string): string | undefined {
  const m = url.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i);
  return m?.[1];
}
