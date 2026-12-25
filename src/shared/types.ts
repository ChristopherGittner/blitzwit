import type { Lang } from './langs.js';
// Shared data model for server and web client.

export const APP_NAME = 'Blitzwit';

export type QuestionType =
  // Scored ("test knowledge")
  | 'quiz'
  | 'truefalse'
  | 'typeanswer'
  | 'slider'
  | 'pin'
  | 'order'
  | 'estimate'
  | 'match'
  | 'groups'
  | 'oddone'
  | 'audio'
  | 'buzzer'
  // Opinions (no points)
  | 'poll'
  | 'scale'
  | 'nps'
  | 'droppin'
  | 'wordcloud'
  | 'openended'
  | 'brainstorm'
  // Presenting
  | 'slide';

export const SCORED_TYPES: QuestionType[] = [
  'quiz',
  'truefalse',
  'typeanswer',
  'slider',
  'pin',
  'order',
  'estimate',
  'match',
  'groups',
  'oddone',
  'audio',
  'buzzer',
];
/** Types answered by picking tiles, like a classic quiz question. */
export const CHOICE_TYPES: QuestionType[] = ['quiz', 'truefalse', 'poll', 'oddone', 'audio'];
/** Types whose answers use the per-question shuffle (display index -> original index). */
export const SHUFFLED_TYPES: QuestionType[] = ['order', 'match', 'groups'];
/** Types that only work in a live game (the host has to be there). */
export const LIVE_ONLY_TYPES: QuestionType[] = ['buzzer'];
export const OPINION_TYPES: QuestionType[] = ['poll', 'scale', 'nps', 'droppin', 'wordcloud', 'openended', 'brainstorm'];
export const QUESTION_TYPES: QuestionType[] = [...SCORED_TYPES, ...OPINION_TYPES, 'slide'];

/** Types that need an image to make sense. */
export const IMAGE_TYPES: QuestionType[] = ['pin', 'droppin'];

export const isScored = (t: QuestionType) => SCORED_TYPES.includes(t);

export interface Choice {
  text: string;
  correct: boolean;
  /** Optional image instead of / next to the text (quiz, poll). */
  image?: string;
  /** match: the partner of this item (right column). */
  match?: string;
  /** groups: index of the group this item belongs to. */
  group?: number;
}

export interface EstimateSpec {
  /** The correct number. */
  answer: number;
  /** Answers within +/- margin score; the closer, the more points. */
  margin: number;
  /** Optional unit shown next to the input, e.g. "m" or "km". */
  unit: string;
}

export interface MediaClip {
  url: string;
  /** Seconds; end 0 = play to the end. */
  start: number;
  end: number;
}

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  answer: number;
  /** Answers within +/- tolerance count as correct. */
  tolerance: number;
}

export interface ScaleSpec {
  /** Number of steps: 2-10, values 1..steps. */
  steps: number;
  minLabel: string;
  maxLabel: string;
}

/**
 * Circle on an image, in relative coordinates (0..1 of width / height). r is relative to the width.
 * aspect is the image's width / height, so the circle stays round on non-square images.
 */
export interface PinArea {
  x: number;
  y: number;
  r: number;
  aspect?: number;
}

export type ImageEffect = 'none' | 'reveal';

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  /** slide: extra body text. */
  body?: string;
  /** URL of an image shown with the question (uploaded or external). */
  image?: string;
  imageEffect?: ImageEffect;
  /** YouTube link or direct video URL, with optional start/end seconds. */
  video?: { url: string; start: number; end: number };
  /** Seconds players have to answer. */
  timeLimit: number;
  /** Points multiplier: 0 = no points, 1 = standard, 2 = double. */
  points: 0 | 1 | 2;
  /** quiz / truefalse / poll: the options. order: the items in their correct order. */
  choices: Choice[];
  /** typeanswer: accepted answers (case and accent insensitive). */
  accepted: string[];
  slider: SliderSpec;
  scale: ScaleSpec;
  pinArea: PinArea;
  /** brainstorm: ideas per player (1-3). */
  maxIdeas: number;
  estimate: EstimateSpec;
  /** groups: the 2-3 group names. */
  groups: string[];
  /** audio: the clip the host plays (uploaded or a direct link to an audio file). */
  audio?: MediaClip;
}

export type ThemeId = 'lagoon' | 'sunset' | 'forest' | 'galaxy' | 'candy' | 'paper';
export const THEMES: ThemeId[] = ['lagoon', 'sunset', 'forest', 'galaxy', 'candy', 'paper'];

export interface Quiz {
  id: string;
  title: string;
  description: string;
  cover?: string;
  theme: ThemeId;
  questions: Question[];
  createdAt: string;
  updatedAt: string;
  /** Server-managed. */
  ownerId?: string;
  shared?: boolean;
}

export interface QuizSummary {
  id: string;
  title: string;
  description: string;
  cover?: string;
  theme: ThemeId;
  questionCount: number;
  updatedAt: string;
  ownerName: string;
  mine: boolean;
  shared: boolean;
  /** Browser only: false when the latest version is only in browser storage, not in a file. */
  backedUp?: boolean;
}

/** What a player submits. */
export type Answer =
  | { kind: 'choice'; indices: number[] } // quiz, truefalse, poll
  | { kind: 'text'; value: string } // typeanswer, wordcloud, openended
  | { kind: 'number'; value: number } // slider, scale, nps
  | { kind: 'order'; order: number[] } // order: indices of the shuffled items, in the player's chosen order
  | { kind: 'point'; x: number; y: number } // pin, droppin
  | { kind: 'ideas'; values: string[] } // brainstorm
  | { kind: 'pairs'; pairs: number[] } // match: pairs[left index] = displayed right index
  | { kind: 'groups'; groups: number[] } // groups: group index per displayed item
  | { kind: 'buzz'; correct: boolean }; // buzzer: recorded by the game when the host judges

export type Phase = 'lobby' | 'getready' | 'question' | 'reveal' | 'vote' | 'scoreboard' | 'podium';

export type MusicId = 'bouncy' | 'chill' | 'arcade';
export const MUSIC: MusicId[] = ['bouncy', 'chill', 'arcade'];

/** Where an uploaded soundtrack can be used. */
export type SoundtrackSlot = 'lobby' | 'question' | 'podium';
export const SOUNDTRACK_SLOTS: SoundtrackSlot[] = ['lobby', 'question', 'podium'];

/** An audio file an admin uploaded, played instead of the built-in music. */
export interface Soundtrack {
  id: string;
  name: string;
  slot: SoundtrackSlot;
  url: string;
  size: number;
  createdAt: string;
}

/** Music an admin set for games whose host didn't pick any: a built-in or `custom:<soundtrack id>` per part. */
export type MusicDefaults = Record<SoundtrackSlot, string>;
export const BUILT_IN_MUSIC: MusicDefaults = { lobby: 'bouncy', question: 'builtin', podium: 'builtin' };

export interface SoundtrackList {
  tracks: Soundtrack[];
  defaults: MusicDefaults;
}

/** Game option value that points to an uploaded soundtrack. */
export const customMusic = (id: string) => `custom:${id}`;
export const customMusicId = (value: string | undefined) => (value?.startsWith('custom:') ? value.slice(7) : undefined);

export interface GameOptions {
  /** Randomise answer order for quiz questions. */
  shuffleAnswers: boolean;
  /** Give bonus points for answer streaks. */
  streakBonus: boolean;
  /** Show question and answer text on player devices too (accessibility). */
  showTextOnDevices: boolean;
  /** Generate a fun nickname instead of letting players type one. */
  nicknameGenerator: boolean;
  /** Filter rude words in nicknames and free text answers. */
  wordFilter: boolean;
  /** Team mode: players play in 2-4 teams, team score = average of members. */
  teamMode: boolean;
  /** Each player may use double points, 50/50 and time freeze once per game. */
  powerUps: boolean;
  /** Wrong or missing answers knock players out until one is left. */
  battleRoyale: boolean;
  teamCount: number;
  /** Lobby music: 'default' (the admin's choice), a built-in style or `custom:<soundtrack id>`. */
  music: string;
  /** Question music: 'default' (the admin's choice), 'builtin' or `custom:<soundtrack id>`. */
  questionMusic: string;
  /** Podium music: 'default' (the admin's choice), 'builtin' or `custom:<soundtrack id>`. */
  podiumMusic: string;
}

export const DEFAULT_OPTIONS: GameOptions = {
  shuffleAnswers: false,
  streakBonus: true,
  showTextOnDevices: true,
  nicknameGenerator: false,
  wordFilter: true,
  teamMode: false,
  powerUps: false,
  battleRoyale: false,
  teamCount: 2,
  music: 'default',
  questionMusic: 'default',
  podiumMusic: 'default',
};

/** A question saved for reuse across quizzes. */
export interface BankItem {
  id: string;
  question: Question;
  tags: string[];
  createdAt: string;
  ownerName?: string;
}

export type PowerUp = 'double' | 'fifty' | 'freeze';
export const POWER_UPS: PowerUp[] = ['double', 'fifty', 'freeze'];

export type BadgeId = 'speedster' | 'onfire' | 'sharpshooter' | 'climber' | 'survivor';
export interface Badge {
  badge: BadgeId;
  name: string;
  avatar: string;
}

export const AVATARS = ['🦊', '🐼', '🦉', '🐙', '🦄', '🐸', '🐧', '🦁', '🐨', '🦖', '🐝', '🐳', '🦩', '🐢', '🦔', '🐯'];
export const TEAM_COUNT_MAX = 4;

/** Question as sent to players: no correct answers. */
export interface PublicQuestion {
  type: QuestionType;
  text: string;
  body?: string;
  image?: string;
  imageEffect?: ImageEffect;
  video?: { url: string; start: number; end: number };
  timeLimit: number;
  points: 0 | 1 | 2;
  /** Choice texts (for order: shuffled items). */
  choices: string[];
  choiceImages: (string | undefined)[];
  /** For quiz: how many options are correct (lets the UI allow multi-select). */
  correctCount: number;
  slider?: { min: number; max: number; step: number };
  scale?: ScaleSpec;
  maxIdeas?: number;
  /** match: right-hand items, shuffled. */
  matches?: string[];
  /** groups: group names. */
  groups?: string[];
  /** estimate: unit. */
  unit?: string;
  audio?: MediaClip;
}

export interface PlayerResult {
  correct: boolean;
  points: number;
  streak: number;
  /** Was this a question without right/wrong (opinion)? */
  neutral: boolean;
  answered: boolean;
}

export interface LeaderEntry {
  id: string;
  name: string;
  avatar: string;
  score: number;
  rank: number;
  /** Rank before the last question, for movement animations. */
  prevRank?: number;
  streak: number;
}

export interface TeamEntry {
  team: number;
  score: number;
  members: number;
  rank: number;
}

export interface Idea {
  id: number;
  text: string;
  votes: number;
}

export interface RevealData {
  /** quiz/truefalse/poll: answers per choice. scale/nps: answers per value. */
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
  /** pin/droppin: where players tapped. */
  points?: { x: number; y: number; correct: boolean }[];
  pinArea?: PinArea;
  /** scale/nps */
  average?: number;
  nps?: { score: number; promoters: number; passives: number; detractors: number };
  /** wordcloud: word frequencies. openended: answer texts. */
  words?: { text: string; count: number }[];
  texts?: string[];
  /** estimate: the answer, every guess and the closest players. */
  estimate?: { answer: number; unit: string; values: number[]; closest: { name: string; avatar: string; value: number }[] };
  /** match: the correct pairs. */
  pairs?: { left: string; right: string }[];
  /** groups: the correct sorting. */
  groupSolution?: { name: string; items: string[] }[];
  /** match / groups: players who got everything right. */
  allCorrectCount?: number;
  /** battle royale: players knocked out by this question. */
  knockedOut?: string[];
  /** buzzer: who got it. */
  buzzWinner?: { name: string; avatar: string };
  /** brainstorm */
  ideas?: Idea[];
  voted?: boolean;
  answeredCount: number;
}

export interface PlayerInfo {
  id: string;
  name: string;
  avatar: string;
  team?: number;
  score: number;
  connected: boolean;
}

export interface HostView {
  pin: string;
  phase: Phase;
  quizTitle: string;
  theme: ThemeId;
  questionIndex: number;
  questionCount: number;
  question?: PublicQuestion;
  remainingMs: number;
  /** Total time of the current timer (question or vote). */
  totalMs: number;
  players: PlayerInfo[];
  answeredCount: number;
  reveal?: RevealData;
  leaderboard: LeaderEntry[];
  teams?: TeamEntry[];
  locked: boolean;
  options: GameOptions;
  reportId?: string;
  /** buzzer: who is answering right now, and whether the clock is paused. */
  buzz?: { playerId: string; name: string; avatar: string };
  paused?: boolean;
  /** buzzer: the answer key. Only on the host's own screen (never on the TV view). */
  answerKey?: string[];
  /** Secret for the TV view link (host screen only). */
  tvToken?: string;
  /** A test game with bots. */
  test?: boolean;
  /** battle royale: players still in the game. */
  alive?: number;
  /** podium: achievement badges. */
  badges?: Badge[];
}

export interface PlayerView {
  pin: string;
  phase: Phase;
  theme: ThemeId;
  playerId: string;
  name: string;
  avatar: string;
  team?: number;
  teamRank?: number;
  score: number;
  rank: number;
  playerCount: number;
  questionIndex: number;
  questionCount: number;
  question?: PublicQuestion;
  remainingMs: number;
  totalMs: number;
  answered: boolean;
  result?: PlayerResult;
  showText: boolean;
  /** Name of the player directly ahead (for "x points behind ..."). */
  ahead?: { name: string; gap: number };
  /** Power-ups still available, and what is active for the current question. */
  powerUps?: Record<PowerUp, boolean>;
  active?: { double?: boolean; freeze?: boolean; hidden?: number[] };
  /** battle royale: knocked out (watching only). */
  out?: boolean;
  alive?: number;
  /** podium: badges this player earned. */
  badges?: BadgeId[];
  /** buzzer: open = may buzz, you = your turn to answer, other = someone else answers, out = wrong already. */
  buzz?: { state: 'open' | 'you' | 'other' | 'out'; name?: string };
  paused?: boolean;
  /** brainstorm vote phase: ideas to vote on (own ideas excluded). */
  voteIdeas?: { id: number; text: string }[];
  voted?: boolean;
}

export type ReportKind = 'live' | 'challenge';

export interface ReportSummary {
  id: string;
  kind: ReportKind;
  quizTitle: string;
  playedAt: string;
  deadline?: string;
  playerCount: number;
  questionCount: number;
}

export interface ReportAnswer {
  answer: string;
  correct: boolean;
  points: number;
  timeMs: number | null;
}

export interface Report {
  id: string;
  kind: ReportKind;
  quizId: string;
  quizTitle: string;
  playedAt: string;
  deadline?: string;
  questions: { text: string; type: QuestionType }[];
  players: {
    name: string;
    team?: number;
    score: number;
    rank: number;
    finished?: boolean;
    answers: ReportAnswer[];
  }[];
  teams?: TeamEntry[];
  ownerId?: string;
}

/** Self-paced challenge (assignment) that players do on their own via a link. */
export interface Challenge {
  id: string;
  quiz: Quiz;
  options: Pick<GameOptions, 'shuffleAnswers' | 'streakBonus' | 'wordFilter'>;
  createdAt: string;
  deadline: string;
  /** display index -> original index per question (same for every player). */
  shuffles: number[][];
  players: ChallengePlayer[];
  ownerId?: string;
  /** Started without an account: hash of the key that manages it, and its media folder. */
  open?: { keyHash: string; media: string };
}

export interface ChallengePlayer {
  id: string;
  token: string;
  name: string;
  avatar: string;
  score: number;
  streak: number;
  current: number;
  /** Server time when the current question was handed out. */
  startedAt?: number;
  answers: ReportAnswer[];
  finished: boolean;
}

export interface ChallengeSummary {
  id: string;
  quizTitle: string;
  createdAt: string;
  deadline: string;
  playerCount: number;
  finishedCount: number;
  open: boolean;
}

/** What a challenge player sees for the current step. */
export interface ChallengeStep {
  done: boolean;
  index: number;
  total: number;
  score: number;
  question?: PublicQuestion;
  remainingMs: number;
  rank?: number;
  playerCount?: number;
}

export interface ChallengeFeedback {
  correct: boolean;
  neutral: boolean;
  points: number;
  score: number;
  streak: number;
  /** Human-readable correct answer for scored questions. */
  solution?: string;
}

export interface ChallengeInfo {
  id: string;
  title: string;
  description: string;
  theme: ThemeId;
  questionCount: number;
  deadline: string;
  open: boolean;
}

export type Role = 'admin' | 'host';

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  disabled: boolean;
  createdAt: string;
  email?: string;
  emailVerified: boolean;
  /** False for accounts that only sign in with SSO or passkeys. */
  hasPassword: boolean;
  /** Signed up by email and not verified yet. */
  pending: boolean;
  /** Self-registered and waiting for an admin to approve the account. */
  awaitingApproval: boolean;
  /** Upload quota override in MB: null = server default, 0 = unlimited. */
  quotaMb?: number | null;
  /** Browser only: working without an account, everything is stored on this computer. */
  local?: boolean;
}

/** Hosting without an account: quizzes stay on the presenter's computer, the server keeps a copy only while needed. */
export interface OpenHostingSettings {
  enabled: boolean;
  /** Pictures and sounds of one game or challenge, in MB. */
  gameMb: number;
  /** All temporary files together, in MB. */
  totalMb: number;
  /** Games and challenges one IP address may start per hour. */
  gamesPerHour: number;
  /** Longest run time of a self-paced challenge in days; 0 = no challenges without an account. */
  challengeDays: number;
}
export const DEFAULT_OPEN_HOSTING: OpenHostingSettings = { enabled: false, gameMb: 50, totalMb: 2048, gamesPerHour: 60, challengeDays: 7 };
/** How long the results of an account-less challenge stay on the server after its deadline. */
export const OPEN_RESULT_DAYS = 7;

/** Whether hosts can share quizzes with all other hosts on the server. */
export interface SharingSettings {
  enabled: boolean;
}

/** Whether the server counts anonymous daily totals (see src/server/stats.ts). */
export interface StatsSettings {
  enabled: boolean;
}

/** Counts about people from 1 to one less than this are only shown as "fewer than 5". */
export const STATS_FEW = 5;
export type Count = number | 'few';
export type StatsRange = 7 | 30 | 90 | 365;
export const STATS_RANGES: StatsRange[] = [7, 30, 90, 365];
/** Pages whose views are counted. */
export type StatsPage = 'start' | 'help';

export interface StatsTotals {
  enabled: boolean;
  /** First day of the range, YYYY-MM-DD. */
  from: string;
  /** One entry per day (YYYY-MM-DD), or per month (YYYY-MM) for a whole year. */
  perBucket: { bucket: string; games: number; players: Count }[];
  /** Totals by key, such as "theme.forest". Keys that never happened are missing. */
  counts: Record<string, Count>;
  playersPerGame: number | null;
  gameSeconds: number | null;
  responseMs: number | null;
}

/** What the Statistics page shows. */
export interface StatsReport extends StatsTotals {
  accounts: { total: number; new: number };
  /** The server right now, in bytes and seconds. */
  server: { memory: number; diskFree: number; diskTotal: number; uptime: number };
}

/** Admin limits for hosts (admins are not limited). 0 = unlimited. */
export interface LimitSettings {
  quotaMb: number;
  maxQuizzes: number;
  uploadsPerHour: number;
}
export const DEFAULT_LIMITS: LimitSettings = { quotaMb: 100, maxQuizzes: 200, uploadsPerHour: 60 };
/** What a host has used. Limits are 0 when unlimited. */
export interface StorageUsage {
  usedBytes: number;
  quotaBytes: number;
  quizzes: number;
  maxQuizzes: number;
}

export interface PasskeyInfo {
  id: string;
  name: string;
  createdAt: string;
  lastUsed?: string;
}

export interface IdentityInfo {
  provider: string;
  providerName: string;
  email?: string;
  createdAt: string;
}

export type SmtpSecurity = 'tls' | 'starttls' | 'none';

export interface SmtpSettings {
  host: string;
  port: number;
  security: SmtpSecurity;
  user: string;
  /** Write-only: never sent to the browser. Empty on save = keep the stored one. */
  password?: string;
  passwordSet?: boolean;
  from: string;
}

/** 'github' is plain OAuth 2.0; everything else speaks OpenID Connect. */
export type SsoKind = 'oidc' | 'github';

export interface SsoProvider {
  id: string;
  kind: SsoKind;
  /** Button label, e.g. "Google" or "Company login". */
  name: string;
  /** OIDC issuer URL, e.g. https://accounts.google.com. Not used for GitHub. */
  issuer: string;
  clientId: string;
  /** Write-only, like the SMTP password. */
  clientSecret?: string;
  clientSecretSet?: boolean;
  /** Create a host account on first SSO login. Otherwise only existing users can sign in. */
  autoCreate: boolean;
  /** If set, only these email domains may sign in or be created (e.g. "example.com"). */
  allowedDomains: string[];
  enabled: boolean;
}

export interface AuthSettings {
  smtp: SmtpSettings | null;
  /** Anyone may sign up with an email address (needs SMTP). */
  emailSignup: boolean;
  /** If set, only these email domains may sign up. */
  signupDomains: string[];
  /**
   * The address people use to open Blitzwit, e.g. https://quiz.example.com.
   * Links in emails are built from it (never from the request's Host header). PUBLIC_URL env wins.
   */
  publicUrl?: string;
  /** New self-registered accounts (email or SSO) must be approved by an admin. */
  requireApproval: boolean;
  passkeys: boolean;
  sso: SsoProvider[];
}

export interface PublicAuthConfig {
  emailSignup: boolean;
  passwordReset: boolean;
  passkeys: boolean;
  sso: { id: string; name: string; kind: SsoKind }[];
}

export interface ApiTokenInfo {
  id: string;
  name: string;
  createdAt: string;
  lastUsed?: string;
}

export interface AppConfig {
  name: string;
  /** No users exist yet: the first visitor creates the admin account. */
  needsSetup: boolean;
  version: string;
  auth: PublicAuthConfig;
  /** The configured public address (PUBLIC_URL or admin setting); join links and QR codes use it. */
  publicUrl?: string;
  /** An AI provider is set up, so hosts can generate quizzes. */
  ai?: boolean;
  /** Legal pages that have text (shown as footer links). */
  legal?: LegalPage[];
  /** Set when people can create and host quizzes without an account. */
  open?: Pick<OpenHostingSettings, 'gameMb' | 'challengeDays'>;
  /** Hosts can share quizzes with each other. */
  sharing: boolean;
  /** The server counts page views and languages, so the browser reports them. */
  stats: boolean;
}

export type LegalPage = 'imprint' | 'privacy' | 'terms';
export const LEGAL_PAGES: LegalPage[] = ['imprint', 'privacy', 'terms'];
export type LegalText = { en: string; de: string };
/** Admin settings for running a public server. */
export interface LegalSettings {
  pages: Record<LegalPage, LegalText>;
  /** Delete game reports (and finished challenges) after this many days. 0 = keep forever. */
  reportDays: number;
}

export type ContentReportReason = 'offensive' | 'illegal' | 'copyright' | 'personal' | 'wrong' | 'other';
export const CONTENT_REPORT_REASONS: ContentReportReason[] = ['offensive', 'illegal', 'copyright', 'personal', 'wrong', 'other'];
/** A complaint about a quiz, sent by anyone (players included). */
export interface ContentReport {
  id: string;
  quizId: string;
  quizTitle: string;
  ownerName: string;
  source: 'live' | 'challenge';
  reason: ContentReportReason;
  details: string;
  contact: string;
  createdAt: string;
  /** Text of the reported quiz, when the server doesn't store the quiz itself. */
  content?: string;
  /** PIN or challenge id, for quizzes hosted without an account. */
  ref?: string;
}

export type AiProvider = 'off' | 'anthropic' | 'openai';
/** Admin setting for the AI quiz generator. apiKey is never sent to the browser. */
export interface AiSettings {
  provider: AiProvider;
  /** Empty = provider default. */
  model: string;
  /** OpenAI-compatible endpoints only, e.g. http://ollama:11434/v1 */
  baseUrl: string;
  apiKey: string;
  apiKeySet?: boolean;
  /** Turned off for this server with AI_GENERATOR=off. */
  locked?: boolean;
}
export type AiQuestionType = 'quiz' | 'truefalse' | 'order' | 'estimate' | 'typeanswer';
export const AI_QUESTION_TYPES: AiQuestionType[] = ['quiz', 'truefalse', 'order', 'estimate', 'typeanswer'];
export interface AiGenerateInput {
  mode: 'topic' | 'text';
  topic?: string;
  text?: string;
  count: number;
  lang: Lang;
  types: AiQuestionType[];
  difficulty: 'easy' | 'medium' | 'hard';
  theme?: ThemeId;
}

/** Acks used by socket events. */
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };
