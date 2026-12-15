// Shared data model for server and web client.

export const APP_NAME = 'Blitzwit';

export type QuestionType = 'quiz' | 'truefalse' | 'typeanswer' | 'slider' | 'poll' | 'order';

export const QUESTION_TYPES: QuestionType[] = ['quiz', 'truefalse', 'typeanswer', 'slider', 'poll', 'order'];

export interface Choice {
  text: string;
  correct: boolean;
}

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  answer: number;
  /** Answers within +/- tolerance count as correct. */
  tolerance: number;
}

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  /** URL of an image shown with the question (uploaded or external). */
  image?: string;
  /** Seconds players have to answer. */
  timeLimit: number;
  /** Points multiplier: 0 = no points, 1 = standard, 2 = double. */
  points: 0 | 1 | 2;
  /** quiz / truefalse / poll: the options. order: the items in their correct order. */
  choices: Choice[];
  /** typeanswer: accepted answers (case and accent insensitive). */
  accepted: string[];
  slider: SliderSpec;
}

export interface Quiz {
  id: string;
  title: string;
  description: string;
  cover?: string;
  questions: Question[];
  createdAt: string;
  updatedAt: string;
}

export interface QuizSummary {
  id: string;
  title: string;
  description: string;
  cover?: string;
  questionCount: number;
  updatedAt: string;
}

/** What a player submits. */
export type Answer =
  | { kind: 'choice'; indices: number[] } // quiz, truefalse, poll
  | { kind: 'text'; value: string } // typeanswer
  | { kind: 'number'; value: number } // slider
  | { kind: 'order'; order: number[] }; // order: indices of the shuffled items, in the player's chosen order

export type Phase = 'lobby' | 'getready' | 'question' | 'reveal' | 'scoreboard' | 'podium';

export interface GameOptions {
  /** Randomise answer order for quiz questions. */
  shuffleAnswers: boolean;
  /** Give bonus points for answer streaks. */
  streakBonus: boolean;
  /** Show question and answer text on player devices too (accessibility). */
  showTextOnDevices: boolean;
  /** Generate a fun nickname instead of letting players type one. */
  nicknameGenerator: boolean;
}

export const DEFAULT_OPTIONS: GameOptions = {
  shuffleAnswers: false,
  streakBonus: true,
  showTextOnDevices: true,
  nicknameGenerator: false,
};

/** Question as sent to players: no correct answers. */
export interface PublicQuestion {
  type: QuestionType;
  text: string;
  image?: string;
  timeLimit: number;
  points: 0 | 1 | 2;
  /** Choice texts (for order: shuffled items). */
  choices: string[];
  /** For quiz: how many options are correct (lets the UI allow multi-select). */
  correctCount: number;
  slider?: { min: number; max: number; step: number };
}

export interface PlayerResult {
  correct: boolean;
  points: number;
  streak: number;
  /** Was this a question without right/wrong (poll)? */
  neutral: boolean;
  answered: boolean;
}

export interface LeaderEntry {
  id: string;
  name: string;
  score: number;
  rank: number;
  /** Rank before the last question, for movement animations. */
  prevRank?: number;
  streak: number;
}

export interface RevealData {
  /** quiz/truefalse/poll: answers per choice. */
  counts: number[];
  /** Indices of correct choices (quiz/truefalse). */
  correct: number[];
  /** typeanswer: accepted answers and the most common submitted ones. */
  accepted?: string[];
  topTexts?: { text: string; count: number; correct: boolean }[];
  /** slider: correct value and submitted values. */
  sliderAnswer?: number;
  sliderTolerance?: number;
  sliderValues?: number[];
  /** order: correct order as item texts, and how many got it right. */
  correctOrder?: string[];
  orderCorrectCount?: number;
  answeredCount: number;
}

export interface PlayerInfo {
  id: string;
  name: string;
  score: number;
  connected: boolean;
}

export interface HostView {
  pin: string;
  phase: Phase;
  quizTitle: string;
  questionIndex: number;
  questionCount: number;
  question?: PublicQuestion;
  remainingMs: number;
  players: PlayerInfo[];
  answeredCount: number;
  reveal?: RevealData;
  leaderboard: LeaderEntry[];
  locked: boolean;
  options: GameOptions;
  reportId?: string;
}

export interface PlayerView {
  pin: string;
  phase: Phase;
  playerId: string;
  name: string;
  score: number;
  rank: number;
  playerCount: number;
  questionIndex: number;
  questionCount: number;
  question?: PublicQuestion;
  remainingMs: number;
  answered: boolean;
  result?: PlayerResult;
  showText: boolean;
  /** Name of the player directly ahead (for "x points behind ..."). */
  ahead?: { name: string; gap: number };
}

export interface ReportSummary {
  id: string;
  quizTitle: string;
  playedAt: string;
  playerCount: number;
  questionCount: number;
}

export interface Report {
  id: string;
  quizId: string;
  quizTitle: string;
  playedAt: string;
  questions: { text: string; type: QuestionType }[];
  players: {
    name: string;
    score: number;
    rank: number;
    answers: { answer: string; correct: boolean; points: number; timeMs: number | null }[];
  }[];
}

export interface AppConfig {
  name: string;
  requiresAuth: boolean;
  version: string;
}

/** Acks used by socket events. */
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };
