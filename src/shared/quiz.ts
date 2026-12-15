import { QUESTION_TYPES, type Choice, type Question, type QuestionType, type Quiz } from './types.js';

export const TIME_LIMITS = [5, 10, 20, 30, 45, 60, 90, 120, 240];
export const MAX_CHOICES = 6;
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
  } else if (type === 'quiz' || type === 'poll' || type === 'order') {
    const keep = q.type === 'truefalse' ? [] : q.choices;
    const choices = keep.length >= 2 ? keep : [...keep, ...emptyChoices(4 - keep.length)];
    next.choices = choices.map((c, i) => ({
      text: c.text,
      correct: type === 'quiz' ? c.correct || (i === 0 && !choices.some((x) => x.correct)) : type === 'order',
    }));
  }
  if (type === 'typeanswer' && next.accepted.length === 0) next.accepted = [''];
  return next;
}

function emptyChoices(n: number): Choice[] {
  return Array.from({ length: Math.max(n, 0) }, () => ({ text: '', correct: false }));
}

const str = (v: unknown, max: number, fallback = ''): string =>
  typeof v === 'string' ? v.slice(0, max) : fallback;
const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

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
    cover: str(o.cover, 500) || undefined,
    questions: rawQs.map(sanitizeQuestion),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export function sanitizeQuestion(input: unknown): Question {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const type: QuestionType = QUESTION_TYPES.includes(o.type as QuestionType) ? (o.type as QuestionType) : 'quiz';
  const rawChoices = Array.isArray(o.choices) ? o.choices.slice(0, MAX_CHOICES) : [];
  const choices: Choice[] = rawChoices.map((c) => {
    const co = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
    return { text: str(co.text, 120), correct: co.correct === true };
  });
  const s = (o.slider && typeof o.slider === 'object' ? o.slider : {}) as Record<string, unknown>;
  const min = num(s.min, 0);
  const max = Math.max(num(s.max, 100), min + 1);
  const points = o.points === 0 || o.points === 2 ? o.points : 1;
  const q: Question = {
    id: str(o.id, 40) || randomId(),
    type,
    text: str(o.text, 300),
    image: str(o.image, 500) || undefined,
    timeLimit: Math.min(Math.max(Math.round(num(o.timeLimit, 20)), 5), 240),
    points,
    choices,
    accepted: (Array.isArray(o.accepted) ? o.accepted : []).slice(0, 10).map((a) => str(a, 60)),
    slider: {
      min,
      max,
      step: Math.max(num(s.step, 1), 0.0001),
      answer: Math.min(Math.max(num(s.answer, min), min), max),
      tolerance: Math.max(num(s.tolerance, 0), 0),
    },
  };
  if (type === 'truefalse' && q.choices.length !== 2) return withTypeDefaults(q, 'truefalse');
  return q;
}

/** Returns a list of problems that prevent hosting (empty = ok). Keys are i18n keys. */
export function validateForPlay(quiz: Quiz): { index: number; problem: string }[] {
  const problems: { index: number; problem: string }[] = [];
  if (quiz.questions.length === 0) problems.push({ index: -1, problem: 'problem.noQuestions' });
  quiz.questions.forEach((q, index) => {
    if (!q.text.trim() && !q.image) problems.push({ index, problem: 'problem.noText' });
    const filled = q.choices.filter((c) => c.text.trim());
    switch (q.type) {
      case 'quiz':
        if (filled.length < 2) problems.push({ index, problem: 'problem.twoAnswers' });
        if (!q.choices.some((c) => c.correct && c.text.trim())) problems.push({ index, problem: 'problem.noCorrect' });
        break;
      case 'poll':
      case 'order':
        if (filled.length < 2) problems.push({ index, problem: 'problem.twoAnswers' });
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
  return { ...q, choices: q.choices.filter((c) => c.text.trim()), accepted: q.accepted.filter((a) => a.trim()) };
}
