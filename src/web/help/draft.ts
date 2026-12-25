import { playableQuestion, sanitizeQuestion } from '../../shared/quiz';
import { evaluate } from '../../shared/scoring';
import { cloudWords } from '../../shared/text';
import type { Question, RevealData } from '../../shared/types';
import type { T } from '../i18n';
import { CROWD, numberReveal, type Sample } from './samples';

/** The choices the made-up crowd picks, over and over: uneven, so the bars differ. */
const PICKS = [0, 1, 0, 2, 1, 0, 3, 2, 0, 4, 1, 5];
/** Guesses around the right slider value, as a share of the whole range. */
const GUESSES = [-0.3, -0.22, -0.16, -0.11, -0.08, -0.05, -0.03, -0.02, 0, 0, 0, 0, 0, 0.02, 0.03, 0.04, 0.06, 0.09, 0.13, 0.18, 0.25];
/** Pins inside the right area, relative to its radius. */
const HITS = [[0, 0.1], [0.4, 0.3], [-0.3, -0.4], [0.5, -0.2], [-0.5, 0.3], [0.1, -0.6], [-0.1, 0.6], [0.2, 0]];
const PINS = [[0.33, 0.68], [0.31, 0.64], [0.45, 0.35], [0.65, 0.55], [0.58, 0.7], [0.24, 0.5], [0.52, 0.52], [0.84, 0.2], [0.62, 0.72], [0.4, 0.62]];

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

/** What the game would play, with labels like "Answer 2" where the presenter has not typed anything yet. */
export function draftQuestion(raw: Question, t: T): Question {
  // The same clean-up as when saving.
  const q = sanitizeQuestion(raw);
  const playable = playableQuestion(q);
  const text = q.text.trim() || q.image ? q.text : t('edit.questionText');
  const or = (value: string | undefined, key: string, i: number) => (value?.trim() ? value : `${t(key)} ${i + 1}`);
  const groups = q.groups.map((g, i) => or(g, 'edit.group', i));
  const accepted = playable.accepted.length ? playable.accepted : [t('edit.answer')];
  // Empty answers are left out in the game. While there are too few to play, show where they will be.
  const choices =
    playable.choices.length >= 2
      ? playable.choices
      : q.choices.map((c, i) => ({
          ...c,
          text: c.image ? c.text : or(c.text, q.type === 'match' ? 'edit.left' : q.type === 'groups' ? 'edit.item' : 'edit.answer', i),
          match: q.type === 'match' ? or(c.match, 'edit.right', i) : c.match,
        }));
  return { ...q, text, groups, accepted, choices };
}

/** The presenter's own question with the answers of a made-up crowd, for the preview in the editor. */
export function draftSample(raw: Question, t: T): Sample {
  const q = draftQuestion(raw, t);
  const n = q.choices.length;
  const ids = q.choices.map((_, i) => i);
  const mixed = ['order', 'match', 'groups'].includes(q.type);
  const shuffle = mixed ? [...ids.filter((i) => i % 2), ...ids.filter((i) => i % 2 === 0)] : ids;
  return { q, shuffle, reveal: { counts: [], correct: [], answeredCount: CROWD - 1, ...crowdAnswers(q, n, t) } };
}

function crowdAnswers(q: Question, n: number, t: T): Partial<RevealData> {
  const numbered = (key: string, count: number) => Array.from({ length: count }, (_, i) => `${t(key)} ${i + 1}`);
  switch (q.type) {
    case 'quiz':
    case 'truefalse':
    case 'oddone':
    case 'audio':
    case 'poll': {
      const all = q.choices.map((_, i) => i);
      const correct = q.type === 'poll' ? [] : all.filter((i) => q.choices[i].correct);
      const others = PICKS.filter((i) => i < n && !correct.includes(i));
      const counts = all.map(() => 0);
      for (let k = 0; k < CROWD - 1; k++) {
        const right = correct.length > 0 && (k % 5 < 3 || !others.length);
        const pick = right ? correct[k % correct.length] : others[k % others.length];
        if (pick !== undefined) counts[pick]++;
      }
      return { counts, correct };
    }
    case 'typeanswer':
      return {
        accepted: q.accepted,
        topTexts: [
          { text: q.accepted[0], count: 14, correct: true },
          { text: `${t('edit.answer')} 2`, count: 6, correct: false },
          { text: `${t('edit.answer')} 3`, count: 3, correct: false },
        ],
      };
    case 'slider': {
      const { min, max, step, answer, tolerance } = q.slider;
      const values = GUESSES.map((g) => clamp(min + Math.round((answer + g * (max - min) - min) / step) * step, min, max));
      return { sliderAnswer: answer, sliderTolerance: tolerance, sliderValues: values, answeredCount: values.length };
    }
    case 'pin':
    case 'droppin': {
      const { x, y, r, aspect = 1 } = q.pinArea;
      const hits = q.type === 'pin' ? HITS.map(([dx, dy]) => [clamp(x + dx * r, 0, 1), clamp(y + dy * r * aspect, 0, 1)]) : [];
      const points = [...hits, ...PINS].map(([px, py]) => ({ x: px, y: py, correct: evaluate(q, { kind: 'point', x: px, y: py }).correct }));
      return { points, pinArea: q.type === 'pin' ? q.pinArea : undefined, answeredCount: points.length };
    }
    case 'order':
      return { correctOrder: q.choices.map((c) => c.text), orderCorrectCount: 19 };
    case 'estimate': {
      const { answer, margin, unit } = q.estimate;
      // Round the guesses to a tenth of the margin's size, so 330 ± 60 gives whole numbers.
      const digits = clamp(1 - Math.floor(Math.log10(margin)), 0, 6);
      const guess = (share: number) => Number((answer + share * margin).toFixed(digits));
      const names = [
        { name: 'Noah', avatar: '🐙', value: guess(-0.1) },
        { name: 'Lena', avatar: '🐼', value: guess(0.2) },
        { name: 'Ben', avatar: '🦖', value: guess(-0.3) },
      ];
      return { estimate: { answer, unit, values: [], closest: names } };
    }
    case 'match':
      return { pairs: q.choices.map((c) => ({ left: c.text, right: c.match ?? '' })), allCorrectCount: 18 };
    case 'groups':
      return {
        groupSolution: q.groups.map((name, g) => ({ name, items: q.choices.filter((c) => c.group === g).map((c) => c.text) })),
        allCorrectCount: 20,
      };
    case 'buzzer':
      return { accepted: q.accepted, buzzWinner: { name: 'Lena', avatar: '🐼' }, answeredCount: 1 };
    case 'scale':
      return numberReveal('scale', [2, 1, 3, 5, 4, 6, 3, 5, 2, 1].slice(0, q.scale.steps));
    case 'nps':
      return numberReveal('nps', [0, 0, 1, 0, 0, 1, 2, 3, 4, 5, 7]);
    case 'wordcloud':
      return { words: cloudWords(numbered('edit.answer', 8).flatMap((w, i) => Array<string>([6, 4, 3, 2, 2, 1, 1, 1][i]).fill(w))) };
    case 'openended':
      return { texts: numbered('edit.answer', 6), answeredCount: 6 };
    case 'brainstorm':
      return { ideas: numbered('edit.idea', 6).map((text, id) => ({ id, text, votes: [11, 9, 7, 5, 4, 3][id] })) };
    case 'slide':
      return { answeredCount: 0 };
  }
}

/** Changes when the answer fields on the phone no longer fit what was entered there. */
export const shapeOf = (q: Question) => JSON.stringify([q.type, q.choices.length, q.groups.length, q.slider, q.scale.steps, q.maxIdeas]);
