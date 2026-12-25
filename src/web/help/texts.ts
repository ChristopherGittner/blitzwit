import type { Lang } from '../../shared/langs';
import type { QuestionType } from '../../shared/types';

export interface TypeHelp {
  /** One sentence for the overview. */
  short: string;
  /** What the big screen shows while the question runs. */
  screen: string;
  /** What players see and do on their own devices. */
  phone: string;
  /** What everyone sees afterwards. */
  results: string;
  /** Scored types only: when an answer counts and what it is worth. */
  points?: string;
  /** What the presenter fills in. */
  setup: string[];
  tip: string;
}

type Four = [string, string, string, string];
type Six = [string, string, string, string, string, string];

/** Texts of the example questions. The positions of the right answers are fixed in samples.ts. */
export interface SampleTexts {
  /** The second choice is right. */
  quiz: { text: string; choices: Four };
  /** Has to be a true statement. */
  truefalse: string;
  typeanswer: { text: string; accepted: string[]; wrong: [string, string] };
  slider: string;
  pin: string;
  /** Items in the right order. */
  order: { text: string; items: Four };
  estimate: string;
  match: { text: string; pairs: [string, string][] };
  /** The first two items belong to the first group. */
  groups: { text: string; groups: [string, string]; items: Four };
  /** The third choice is the odd one out. */
  oddone: { text: string; choices: Four };
  /** The third choice is right: the sound is a doorbell. */
  audio: { text: string; choices: Four };
  buzzer: { text: string; answer: string };
  poll: { text: string; choices: Four };
  scale: { text: string; min: string; max: string };
  nps: string;
  droppin: string;
  /** Ten words, the most frequent first. */
  wordcloud: { text: string; words: string[] };
  openended: { text: string; texts: Six };
  /** Ideas, the most popular first. */
  brainstorm: { text: string; ideas: Six };
  slide: { text: string; body: string };
}

export interface HelpTexts {
  /** How a question runs: title and text. */
  steps: [string, string][];
  /** Good to know for all types: title and text. */
  rules: [string, string][];
  /** The guide for connecting an AI agent. Has to fit the tools in src/server/mcp.ts. */
  ownAi: {
    intro: string;
    /** Create a token, connect the app, ask for a quiz, check it: title and text. */
    steps: [[string, string], [string, string], [string, string], [string, string]];
    prompts: string[];
    notesTitle: string;
    notes: [string, string][];
  };
  types: Record<QuestionType, TypeHelp>;
  samples: SampleTexts;
}

/** Loaded only when someone opens the help. */
export const HELP: Record<Lang, () => Promise<{ default: HelpTexts }>> = {
  en: () => import('../locales/help/en'),
  de: () => import('../locales/help/de'),
  es: () => import('../locales/help/es'),
  fr: () => import('../locales/help/fr'),
  it: () => import('../locales/help/it'),
  pt: () => import('../locales/help/pt'),
  nl: () => import('../locales/help/nl'),
  pl: () => import('../locales/help/pl'),
  tr: () => import('../locales/help/tr'),
};
