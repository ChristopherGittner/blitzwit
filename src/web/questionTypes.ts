import { OPINION_TYPES, SCORED_TYPES, type QuestionType } from '../shared/types';

export const TYPE_ICONS: Record<QuestionType, string> = {
  quiz: '❓',
  truefalse: '⚖️',
  typeanswer: '⌨️',
  slider: '🎚️',
  poll: '📊',
  order: '🧩',
  pin: '📍',
  scale: '📏',
  nps: '🌡️',
  droppin: '🗺️',
  wordcloud: '☁️',
  openended: '💬',
  brainstorm: '💡',
  slide: '🖼️',
  estimate: '🎯',
  match: '🔗',
  groups: '🗂️',
  oddone: '🙃',
  audio: '🎵',
  buzzer: '🔔',
};

export const TYPE_GROUPS: [string, QuestionType[]][] = [
  ['qg.scored', SCORED_TYPES],
  ['qg.opinion', OPINION_TYPES],
  ['qg.present', ['slide']],
];
