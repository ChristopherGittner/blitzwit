import { newQuestion } from '../../shared/quiz';
import { cloudWords } from '../../shared/text';
import type { Answer, Question, QuestionType, RevealData } from '../../shared/types';
import type { SampleTexts } from './texts';

/** An example question with the answers of a made-up crowd, for the previews on the help pages. */
export interface Sample {
  q: Question;
  /** display index -> original index of the choices. */
  shuffle: number[];
  reveal: RevealData;
}

/** Players in the example game. "You" are one of them and have not answered yet. */
export const CROWD = 24;

const ISLAND = '/samples/island.svg';
const TREASURE = { x: 0.744, y: 0.73, r: 0.07, aspect: 800 / 500 };

const spread = (counts: number[], first: number) => counts.flatMap((n, i) => Array<number>(n).fill(first + i));
const mean = (v: number[]) => Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10;

export function numberReveal(type: QuestionType, counts: number[]): RevealData {
  const values = spread(counts, type === 'nps' ? 0 : 1);
  const data: RevealData = { counts, correct: [], answeredCount: values.length, average: mean(values) };
  if (type === 'nps') {
    const promoters = values.filter((v) => v >= 9).length;
    const detractors = values.filter((v) => v <= 6).length;
    data.nps = { promoters, detractors, passives: values.length - promoters - detractors, score: Math.round(((promoters - detractors) / values.length) * 100) };
  }
  return data;
}

export function makeSample(type: QuestionType, texts: SampleTexts): Sample {
  const answeredCount = CROWD - 1;
  const sample = (q: Partial<Question>, reveal: Partial<RevealData>, shuffle?: number[]): Sample => {
    const question = { ...newQuestion(type), ...q };
    return { q: question, shuffle: shuffle ?? question.choices.map((_, i) => i), reveal: { counts: [], correct: [], answeredCount, ...reveal } };
  };
  const choices = (list: string[], correct: number) => list.map((text, i) => ({ text, correct: i === correct }));

  switch (type) {
    case 'quiz': {
      const x = texts.quiz;
      return sample({ text: x.text, choices: choices(x.choices, 1) }, { counts: [3, 14, 4, 2], correct: [1] });
    }
    case 'truefalse':
      return sample({ text: texts.truefalse, timeLimit: 10 }, { counts: [15, 8], correct: [0] });
    case 'typeanswer': {
      const { text, accepted, wrong } = texts.typeanswer;
      return sample(
        { text, accepted },
        {
          accepted,
          topTexts: [
            { text: accepted[0], count: 14, correct: true },
            { text: wrong[0], count: 6, correct: false },
            { text: wrong[1], count: 3, correct: false },
          ],
        },
      );
    }
    case 'slider':
      return sample(
        { text: texts.slider, slider: { min: 1950, max: 2000, step: 1, answer: 1969, tolerance: 2 } },
        { sliderAnswer: 1969, sliderTolerance: 2, sliderValues: [1954, 1958, 1960, 1962, 1964, 1965, 1966, 1967, 1968, 1968, 1969, 1969, 1969, 1970, 1970, 1971, 1972, 1974, 1975, 1979, 1982, 1986, 1991] },
      );
    case 'pin': {
      const hits = [[0.74, 0.72], [0.75, 0.75], [0.73, 0.71], [0.76, 0.73], [0.74, 0.76], [0.72, 0.74], [0.77, 0.71], [0.745, 0.7]];
      const misses = [[0.33, 0.68], [0.31, 0.66], [0.45, 0.35], [0.65, 0.55], [0.58, 0.7], [0.24, 0.5], [0.52, 0.52], [0.84, 0.2], [0.62, 0.72], [0.4, 0.62]];
      return sample(
        { text: texts.pin, image: ISLAND, pinArea: TREASURE },
        {
          points: [...hits.map(([x, y]) => ({ x, y, correct: true })), ...misses.map(([x, y]) => ({ x, y, correct: false }))],
          pinArea: TREASURE,
          answeredCount: hits.length + misses.length,
        },
      );
    }
    case 'order': {
      const { text, items } = texts.order;
      return sample({ text, timeLimit: 30, choices: items.map((item) => ({ text: item, correct: true })) }, { correctOrder: items, orderCorrectCount: 19 }, [2, 0, 3, 1]);
    }
    case 'estimate':
      return sample(
        { text: texts.estimate, timeLimit: 30, estimate: { answer: 330, margin: 60, unit: 'm' } },
        {
          estimate: {
            answer: 330,
            unit: 'm',
            values: [],
            closest: [
              { name: 'Noah', avatar: '🐙', value: 325 },
              { name: 'Lena', avatar: '🐼', value: 340 },
              { name: 'Ben', avatar: '🦖', value: 312 },
            ],
          },
        },
      );
    case 'match': {
      const pairs = texts.match.pairs.map(([left, right]) => ({ left, right }));
      return sample(
        { text: texts.match.text, timeLimit: 45, choices: pairs.map((p) => ({ text: p.left, match: p.right, correct: true })) },
        { pairs, allCorrectCount: 18 },
        [2, 0, 3, 1],
      );
    }
    case 'groups': {
      const { text, groups, items } = texts.groups;
      const groupOf = (i: number) => (i < 2 ? 0 : 1);
      return sample(
        { text, timeLimit: 45, groups, choices: items.map((item, i) => ({ text: item, group: groupOf(i), correct: true })) },
        { groupSolution: groups.map((name, g) => ({ name, items: items.filter((_, i) => groupOf(i) === g) })), allCorrectCount: 20 },
        [2, 0, 3, 1],
      );
    }
    case 'oddone': {
      const x = texts.oddone;
      return sample({ text: x.text, choices: choices(x.choices, 2) }, { counts: [1, 2, 18, 2], correct: [2] });
    }
    case 'audio': {
      const x = texts.audio;
      return sample({ text: x.text, choices: choices(x.choices, 2) }, { counts: [2, 3, 17, 1], correct: [2] });
    }
    case 'buzzer': {
      const accepted = [texts.buzzer.answer];
      return sample({ text: texts.buzzer.text, accepted }, { accepted, buzzWinner: { name: 'Lena', avatar: '🐼' }, answeredCount: 1 });
    }
    case 'poll': {
      const x = texts.poll;
      return sample({ text: x.text, choices: choices(x.choices, -1) }, { counts: [8, 3, 4, 8] });
    }
    case 'scale': {
      const x = texts.scale;
      return sample({ text: x.text, scale: { steps: 5, minLabel: x.min, maxLabel: x.max } }, numberReveal(type, [6, 3, 4, 5, 5]));
    }
    case 'nps':
      return sample({ text: texts.nps }, numberReveal(type, [0, 0, 1, 0, 0, 1, 2, 3, 4, 5, 7]));
    case 'droppin': {
      const at = [[0.33, 0.7], [0.3, 0.72], [0.35, 0.69], [0.28, 0.6], [0.7, 0.45], [0.72, 0.5], [0.68, 0.42], [0.62, 0.58], [0.6, 0.6], [0.63, 0.55], [0.45, 0.3], [0.5, 0.75], [0.52, 0.78], [0.22, 0.45], [0.58, 0.3]];
      return sample({ text: texts.droppin, image: ISLAND }, { points: at.map(([x, y]) => ({ x, y, correct: false })), answeredCount: at.length });
    }
    case 'wordcloud': {
      const counts = [6, 4, 3, 2, 2, 2, 1, 1, 1, 1];
      const { text, words } = texts.wordcloud;
      return sample({ text, timeLimit: 30 }, { words: cloudWords(words.flatMap((w, i) => Array<string>(counts[i]).fill(w))) });
    }
    case 'openended': {
      const x = texts.openended;
      return sample({ text: x.text }, { texts: x.texts, answeredCount: x.texts.length });
    }
    case 'brainstorm': {
      const votes = [11, 9, 7, 5, 4, 3];
      const x = texts.brainstorm;
      return sample({ text: x.text, maxIdeas: 2 }, { ideas: x.ideas.map((text, id) => ({ id, text, votes: votes[id] })) });
    }
    case 'slide':
      return sample({ ...texts.slide, image: ISLAND }, { answeredCount: 0 });
  }
}

/** The crowd's results with the visitor's own answer added, like in a real game. Indices are display indices. */
export function addAnswer(r: RevealData, q: Question, a: Answer, correct: boolean): RevealData {
  const out: RevealData = { ...r, answeredCount: r.answeredCount + 1 };
  const plus = correct ? 1 : 0;
  switch (a.kind) {
    case 'choice':
      out.counts = r.counts.map((n, i) => n + (a.indices.includes(i) ? 1 : 0));
      break;
    case 'number':
      if (q.type === 'slider') out.sliderValues = [...(r.sliderValues ?? []), a.value];
      else if (q.type === 'estimate' && r.estimate) {
        const dist = (v: number) => Math.abs(v - r.estimate!.answer);
        const closest = [...r.estimate.closest, { ...YOU, value: a.value }].sort((x, y) => dist(x.value) - dist(y.value)).slice(0, 3);
        out.estimate = { ...r.estimate, closest };
      } else return numberReveal(q.type, r.counts.map((n, i) => n + (i === a.value - (q.type === 'nps' ? 0 : 1) ? 1 : 0)));
      break;
    case 'text': {
      const value = a.value.trim().replace(/\s+/g, ' ');
      if (r.words) out.words = cloudWords([...r.words.flatMap((w) => Array<string>(w.count).fill(w.text)), value]);
      if (r.texts) out.texts = [value, ...r.texts];
      if (r.topTexts) {
        const same = r.topTexts.find((x) => x.text.toLowerCase() === value.toLowerCase());
        out.topTexts = same ? r.topTexts.map((x) => (x === same ? { ...x, count: x.count + 1 } : x)) : [...r.topTexts, { text: value, count: 1, correct }];
      }
      break;
    }
    case 'point':
      out.points = [...(r.points ?? []), { x: a.x, y: a.y, correct }];
      break;
    case 'order':
      out.orderCorrectCount = (r.orderCorrectCount ?? 0) + plus;
      break;
    case 'pairs':
    case 'groups':
      out.allCorrectCount = (r.allCorrectCount ?? 0) + plus;
      break;
    case 'ideas':
      out.ideas = [...(r.ideas ?? []), ...a.values.map((text, i) => ({ id: 100 + i, text, votes: 0 }))];
      break;
  }
  return out;
}

export const YOU = { name: 'Mia', avatar: '🦊' };

let bell: string | undefined;
/** A two-tone doorbell for the audio example, made in the browser like all other built-in sounds. */
export function doorbellUrl(): string {
  if (bell) return bell;
  const rate = 22050;
  const n = Math.round(rate * 2.2);
  const wav = new DataView(new ArrayBuffer(44 + n * 2));
  const ascii = (at: number, s: string) => [...s].forEach((ch, i) => wav.setUint8(at + i, ch.charCodeAt(0)));
  ascii(0, 'RIFF');
  wav.setUint32(4, 36 + n * 2, true);
  ascii(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true); // PCM
  wav.setUint16(22, 1, true); // mono
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  ascii(36, 'data');
  wav.setUint32(40, n * 2, true);
  const tone = (t: number, freq: number) =>
    t < 0 ? 0 : Math.min(t * 200, 1) * Math.exp(-3 * t) * (Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(4 * Math.PI * freq * t) + 0.15 * Math.sin(6 * Math.PI * freq * t));
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    wav.setInt16(44 + i * 2, 0x7fff * 0.35 * (tone(t, 659.26) + tone(t - 0.6, 523.25)), true);
  }
  bell = URL.createObjectURL(new Blob([wav.buffer], { type: 'audio/wav' }));
  return bell;
}
