import { sanitizeQuiz } from '../shared/quiz.js';
import type { Store } from './store.js';

const c = (text: string, correct = false) => ({ text, correct });

const SAMPLES = [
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

export async function seedIfEmpty(store: Store): Promise<void> {
  if ((await store.quizCount()) > 0) return;
  for (const s of SAMPLES) await store.saveQuiz(sanitizeQuiz(s));
}
