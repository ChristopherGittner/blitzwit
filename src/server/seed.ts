import { sanitizeQuiz } from '../shared/quiz.js';
import type { Store } from './store.js';

const c = (text: string, correct = false) => ({ text, correct });

const island = '/samples/island.svg';
const treasure = { x: 0.744, y: 0.73, r: 0.07, aspect: 800 / 500 };

const SAMPLES = [
  {
    title: 'Island party: opinions & more',
    description: 'Pin answers, scales, NPS, word clouds, open answers, brainstorming and slides.',
    theme: 'sunset',
    questions: [
      { type: 'slide', text: 'Welcome to Treasure Island!', body: 'Grab your phone. Some questions have no right answer: we just want to hear from you.', image: island },
      { type: 'pin', text: 'Where is the treasure buried?', image: island, timeLimit: 20, pinArea: treasure },
      { type: 'droppin', text: 'Where would you put your beach hut?', image: island, timeLimit: 20 },
      { type: 'scale', text: 'How much do you like pineapple on pizza?', timeLimit: 20, scale: { steps: 5, minLabel: 'Yuck', maxLabel: 'Love it' } },
      { type: 'nps', text: 'How likely are you to recommend this quiz to a friend?', timeLimit: 20 },
      { type: 'wordcloud', text: 'One word: what do you pack for an island trip?', timeLimit: 30 },
      { type: 'openended', text: 'What would you do with the treasure?', timeLimit: 60 },
      { type: 'brainstorm', text: 'Ideas for our next team event?', timeLimit: 60, maxIdeas: 2 },
    ],
  },
  {
    title: 'Inselparty: Meinungen & mehr',
    description: 'Pin-Antworten, Skalen, NPS, Wortwolken, offene Antworten, Brainstorming und Folien.',
    theme: 'forest',
    questions: [
      { type: 'slide', text: 'Willkommen auf der Schatzinsel!', body: 'Schnapp dir dein Handy. Bei manchen Fragen gibt es kein Richtig oder Falsch.', image: island },
      { type: 'pin', text: 'Wo ist der Schatz vergraben?', image: island, timeLimit: 20, pinArea: treasure },
      { type: 'droppin', text: 'Wo würdest du deine Strandhütte bauen?', image: island, timeLimit: 20 },
      { type: 'scale', text: 'Wie sehr magst du Ananas auf Pizza?', timeLimit: 20, scale: { steps: 5, minLabel: 'Igitt', maxLabel: 'Lecker' } },
      { type: 'nps', text: 'Wie wahrscheinlich empfiehlst du dieses Quiz weiter?', timeLimit: 20 },
      { type: 'wordcloud', text: 'Ein Wort: Was packst du für die Insel ein?', timeLimit: 30 },
      { type: 'openended', text: 'Was würdest du mit dem Schatz machen?', timeLimit: 60 },
      { type: 'brainstorm', text: 'Ideen für unser nächstes Teamevent?', timeLimit: 60, maxIdeas: 2 },
    ],
  },
  {
    title: 'Welcome to Blitzwit!',
    description: 'A short tour of every question type.',
    questions: [
      {
        type: 'quiz',
        text: 'Which planet is known as the Red Planet?',
        timeLimit: 20,
        choices: [c('Venus'), c('Mars', true), c('Jupiter'), c('Mercury')],
      },
      {
        type: 'truefalse',
        text: 'Octopuses have three hearts.',
        timeLimit: 10,
        choices: [c('true', true), c('false')],
      },
      {
        type: 'typeanswer',
        text: 'What is the chemical symbol for gold?',
        timeLimit: 20,
        accepted: ['Au'],
      },
      {
        type: 'slider',
        text: 'In which year did the first person walk on the Moon?',
        timeLimit: 20,
        slider: { min: 1950, max: 2000, step: 1, answer: 1969, tolerance: 2 },
      },
      {
        type: 'order',
        text: 'Order these animals from smallest to largest.',
        timeLimit: 30,
        choices: [c('Mouse', true), c('Cat', true), c('Horse', true), c('Blue whale', true)],
      },
      {
        type: 'poll',
        text: 'Which snack powers your brain best?',
        timeLimit: 20,
        points: 0,
        choices: [c('Chocolate'), c('Nuts'), c('Fruit'), c('Coffee')],
      },
    ],
  },
  {
    title: 'Willkommen bei Blitzwit!',
    description: 'Eine kurze Tour durch alle Fragetypen.',
    questions: [
      {
        type: 'quiz',
        text: 'Welcher Fluss fließt durch Wien, Budapest und Belgrad?',
        timeLimit: 20,
        choices: [c('Rhein'), c('Elbe'), c('Donau', true), c('Moldau')],
      },
      {
        type: 'truefalse',
        text: 'Ein Tag auf der Venus dauert länger als ein Jahr auf der Venus.',
        timeLimit: 10,
        choices: [c('true', true), c('false')],
      },
      {
        type: 'typeanswer',
        text: 'Wie heißt die Hauptstadt von Bayern?',
        timeLimit: 20,
        accepted: ['München', 'Muenchen', 'Munich'],
      },
      {
        type: 'slider',
        text: 'Wie hoch ist die Zugspitze (in Metern)?',
        timeLimit: 20,
        slider: { min: 2000, max: 4000, step: 1, answer: 2962, tolerance: 50 },
      },
      {
        type: 'order',
        text: 'Sortiere die Planeten nach Abstand zur Sonne (nah bis fern).',
        timeLimit: 30,
        choices: [c('Merkur', true), c('Venus', true), c('Erde', true), c('Mars', true)],
      },
      {
        type: 'poll',
        text: 'Was ist dein Lieblingsessen auf dem Weihnachtsmarkt?',
        timeLimit: 20,
        points: 0,
        choices: [c('Bratwurst'), c('Gebrannte Mandeln'), c('Crêpes'), c('Glühwein zählt!')],
      },
    ],
  },
];

/** Add the sample quizzes (shared with all hosts) for a fresh instance. */
export function seedSamples(store: Store, ownerId: string): void {
  if (store.quizCount() > 0) return;
  // Save in reverse with increasing timestamps so the newest-first library lists them in this order.
  const base = Date.now();
  [...SAMPLES].reverse().forEach((s, i) => {
    const quiz = sanitizeQuiz(s);
    quiz.updatedAt = new Date(base + i).toISOString();
    store.saveQuiz({ ...quiz, ownerId, shared: true });
  });
}
