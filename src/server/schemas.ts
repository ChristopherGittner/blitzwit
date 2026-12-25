/**
 * zod schemas for every request body and socket payload the server accepts.
 *
 * They check structure, types and size limits at the edge and drop unknown fields.
 * Deeper normalisation (defaults, clamping, type-specific rules) still happens in
 * sanitizeQuiz / the game engine; the schemas make sure only well-formed data gets there.
 */
import { LANGS } from '../shared/langs.js';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { MAX_ITEMS, MAX_QUESTIONS } from '../shared/quiz.js';
import { MEDIA_NAME } from '../shared/media.js';
import { MUSIC, QUESTION_TYPES, SOUNDTRACK_SLOTS, THEMES } from '../shared/types.js';

const musicRef = z.string().regex(/^custom:[A-Za-z0-9_-]{8,40}$/);
const lobbyMusic = z.union([z.enum(MUSIC as [string, ...string[]]), musicRef]);
const builtInOrRef = z.union([z.literal('builtin'), musicRef]);
export const musicDefaultsSchema = z.object({ lobby: lobbyMusic, question: builtInOrRef, podium: builtInOrRef });

// ---------- building blocks ----------

const s = (max: number) => z.string().max(max);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const finite = z.number().finite();
export const password = z.string().min(1).max(200);
export const newPassword = z.string().min(8).max(200);
export const email = z.string().trim().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
const username = z.string().trim().min(3).max(32);
const displayName = s(40).optional();
const lang = z.enum(LANGS).optional();

/**
 * Image and media URLs: our own uploads/samples or http(s) links.
 * No javascript:, data:, quotes or parentheses (they end up in CSS url() and <img src>).
 */
export const mediaUrl = z
  .string()
  .max(500)
  .refine((u) => u === '' || /^(\/uploads\/|\/samples\/|\/local\/|https?:\/\/)[^\s"'()<>\\]*$/i.test(u), 'bad url');

// ---------- quizzes ----------

const choice = z.object({
  text: s(120).optional(),
  correct: z.boolean().optional(),
  image: mediaUrl.optional(),
  match: s(120).optional(),
  group: finite.optional(),
});
const clip = z.object({ url: mediaUrl, start: finite.optional(), end: finite.optional() });

export const questionSchema = z.object({
  id: s(40).optional(),
  type: z.enum(QUESTION_TYPES as [string, ...string[]]),
  text: s(300).optional(),
  body: s(1000).optional(),
  image: mediaUrl.optional(),
  imageEffect: z.enum(['none', 'reveal']).optional(),
  video: z
    .object({ url: z.string().max(500).regex(/^(https?:\/\/[^\s"'<>]*)?$/i), start: finite.optional(), end: finite.optional() })
    .optional(),
  timeLimit: finite.optional(),
  points: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  choices: z.array(choice).max(MAX_ITEMS).optional(),
  accepted: z.array(s(60)).max(10).optional(),
  slider: z.object({ min: finite, max: finite, step: finite, answer: finite, tolerance: finite }).partial().optional(),
  scale: z.object({ steps: finite, minLabel: s(40), maxLabel: s(40) }).partial().optional(),
  pinArea: z.object({ x: finite, y: finite, r: finite, aspect: finite }).partial().optional(),
  maxIdeas: finite.optional(),
  estimate: z.object({ answer: finite, margin: finite, unit: s(20) }).partial().optional(),
  groups: z.array(s(40)).max(3).optional(),
  audio: clip.optional(),
});

export const bankAddSchema = z.object({ question: questionSchema, tags: z.array(s(40)).max(10).optional() });
const legalText = z.object({ en: s(20000), de: s(20000) });
export const legalSettingsSchema = z.object({
  pages: z.object({ imprint: legalText, privacy: legalText, terms: legalText }),
  reportDays: z.number().int().min(0).max(3650),
});
export const contentReportSchema = z
  .object({
    pin: z.string().regex(/^\d{4,8}$/).optional(),
    challenge: z.string().regex(/^[A-Za-z0-9_-]{4,40}$/).optional(),
    reason: z.enum(['offensive', 'illegal', 'copyright', 'personal', 'wrong', 'other']),
    details: s(2000),
    contact: s(200),
    website: s(200).optional(),
  })
  .refine((v) => !!v.pin !== !!v.challenge, { message: 'pin or challenge' });
export const deleteMeSchema = z.object({ password: s(200).optional(), confirm: s(60) });
export const limitSettingsSchema = z.object({
  quotaMb: z.number().int().min(0).max(1_000_000),
  maxQuizzes: z.number().int().min(0).max(100_000),
  uploadsPerHour: z.number().int().min(0).max(10_000),
});
export const aiSettingsSchema = z.object({
  provider: z.enum(['off', 'anthropic', 'openai']),
  model: s(100),
  baseUrl: z.string().max(300).regex(/^(https?:\/\/[^\s"'<>]+)?$/i),
  apiKey: s(500).optional(),
});
export const aiGenerateSchema = z
  .object({
    mode: z.enum(['topic', 'text']),
    topic: s(200).optional(),
    text: s(20000).optional(),
    count: z.number().int().min(3).max(30),
    lang: z.enum(LANGS),
    types: z.array(z.enum(['quiz', 'truefalse', 'order', 'estimate', 'typeanswer'])).min(1).max(5),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    theme: s(20).optional(),
  })
  .refine((v) => (v.mode === 'topic' ? !!v.topic?.trim() : (v.text?.trim().length ?? 0) >= 40), { message: 'missing input' });
export const openHostingSchema = z.object({
  enabled: z.boolean(),
  gameMb: z.number().int().min(1).max(2000),
  totalMb: z.number().int().min(1).max(1_000_000),
  gamesPerHour: z.number().int().min(1).max(10_000),
  challengeDays: z.number().int().min(0).max(90),
});
export const sharingSchema = z.object({ enabled: z.boolean() });
export const statsSettingsSchema = z.object({ enabled: z.boolean() });
export const visitSchema = z.object({ lang, page: z.enum(['start', 'help']).optional() });
export const bankTagsSchema = z.object({ tags: z.array(s(40)).max(10) });

export const quizSchema = z.object({
  title: s(120).optional(),
  description: s(500).optional(),
  cover: mediaUrl.optional(),
  theme: z.enum(THEMES as [string, ...string[]]).optional(),
  questions: z.array(questionSchema).max(MAX_QUESTIONS).optional(),
  shared: z.boolean().optional(),
});

// ---------- hosting without an account ----------

const secret = z.string().min(20).max(100);
export const openPrepareSchema = z.object({
  quiz: quizSchema,
  files: z.array(z.object({ name: z.string().regex(MEDIA_NAME), size: z.number().int().min(1) })).max(1500),
});
export const openChallengeSchema = z.object({ secret, deadline: s(40), options: z.record(z.string(), z.unknown()).optional() });
export const openKeySchema = z.object({ key: secret });
export const openStatusSchema = z.object({ items: z.array(z.object({ id, key: secret })).max(100) });

// ---------- auth & users ----------

export const setupSchema = z.object({ username, password: newPassword, displayName });
export const loginSchema = z.object({ username: s(254), password });
export const updateMeSchema = z.object({ displayName, password: newPassword.optional(), currentPassword: password.optional() });
export const tokenNameSchema = z.object({ name: s(60).optional() });
export const createUserSchema = z.object({
  username,
  password: newPassword,
  displayName,
  role: z.enum(['admin', 'host']).optional(),
  email: email.optional(),
});
export const updateUserSchema = z.object({
  displayName,
  role: z.enum(['admin', 'host']).optional(),
  disabled: z.boolean().optional(),
  password: newPassword.optional(),
  email: z.union([email, z.literal('')]).optional(),
  approve: z.literal(true).optional(),
  quotaMb: z.number().int().min(0).max(1_000_000).nullable().optional(),
});

export const registerSchema = z.object({
  email,
  username,
  password: newPassword,
  displayName,
  lang,
  website: s(200).optional(),
  fillMs: finite.optional(),
});
export const emailOnlySchema = z.object({ email: s(254), lang });
export const tokenSchema = z.object({ token: s(200) });
export const resetSchema = z.object({ token: s(200), password: newPassword });
export const codeSchema = z.object({ code: s(200) });
export const setEmailSchema = z.object({ email: z.union([email, z.literal('')]), lang });
export const passkeyVerifySchema = z.object({ flowId: s(100), response: z.object({ id: s(1500) }).passthrough() });
export const passkeyAddSchema = z.object({ response: z.object({ id: s(1500) }).passthrough(), name: s(60).optional() });
export const recoverySchema = z.object({ username: s(254), code: s(60) });
export const testEmailSchema = z.object({ to: email, lang });

const domains = z.array(s(253)).max(50);
export const settingsSchema = z.object({
  smtp: z
    .object({
      host: s(200),
      port: finite,
      security: z.enum(['tls', 'starttls', 'none']),
      user: s(200),
      password: s(500).optional(),
      from: s(200),
    })
    .nullable(),
  emailSignup: z.boolean(),
  signupDomains: domains,
  requireApproval: z.boolean(),
  passkeys: z.boolean(),
  publicUrl: z.string().max(300).regex(/^(https?:\/\/[^\s/"'<>]+)?$/i).optional(),
  sso: z
    .array(
      z.object({
        id: s(30),
        kind: z.enum(['oidc', 'github']).default('oidc'),
        name: s(40),
        issuer: z.string().max(300).regex(/^(https?:\/\/[^\s"'<>]*)?$/i),
        clientId: s(300),
        clientSecret: s(1000).optional(),
        autoCreate: z.boolean(),
        allowedDomains: domains,
        enabled: z.boolean(),
      }),
    )
    .max(10),
});

// ---------- challenges ----------

export const createChallengeSchema = z.object({ quizId: id, deadline: s(40), options: z.record(z.string(), z.unknown()).optional() });
export const challengeJoinSchema = z.object({ name: s(40), avatar: s(16).optional() });
export const challengeStepSchema = z.object({ token: s(100) });


// ---------- socket payloads ----------

export const gameOptions = z
  .object({
    shuffleAnswers: z.boolean(),
    streakBonus: z.boolean(),
    showTextOnDevices: z.boolean(),
    nicknameGenerator: z.boolean(),
    wordFilter: z.boolean(),
    teamMode: z.boolean(),
    powerUps: z.boolean(),
    battleRoyale: z.boolean(),
    teamCount: z.number().int(),
    music: z.union([z.literal('default'), lobbyMusic]),
    questionMusic: z.union([z.literal('default'), builtInOrRef]),
    podiumMusic: z.union([z.literal('default'), builtInOrRef]),
  })
  .partial();

const pin = z.string().regex(/^\d{6}$/);

export const soundtrackMetaSchema = z.object({
  name: z.string().trim().min(1).max(60),
  slot: z.enum(SOUNDTRACK_SLOTS as [string, ...string[]]),
});

/** The exact shape depends on the question type; the game checks that with validAnswerShape. */
export const answerSchema = z.union([
  z.object({ kind: z.literal('choice'), indices: z.array(z.number().int()).max(MAX_ITEMS) }),
  z.object({ kind: z.literal('text'), value: s(300) }),
  z.object({ kind: z.literal('number'), value: finite }),
  z.object({ kind: z.literal('order'), order: z.array(z.number().int()).max(MAX_ITEMS) }),
  z.object({ kind: z.literal('point'), x: finite, y: finite }),
  z.object({ kind: z.literal('ideas'), values: z.array(s(80)).max(3) }),
  z.object({ kind: z.literal('pairs'), pairs: z.array(z.number().int()).max(MAX_ITEMS) }),
  z.object({ kind: z.literal('groups'), groups: z.array(z.number().int()).max(MAX_ITEMS) }),
]);
// Slides are "answered" with null in self-paced challenges.
export const challengeAnswerSchema = z.object({ token: s(100), index: z.number().int().min(0).max(MAX_QUESTIONS), answer: answerSchema.nullable() });
export const socketSchemas = {
  // test: play against bots, who write in the host's language.
  hostCreate: z.object({ quizId: id, options: gameOptions.optional(), test: z.boolean().optional(), lang }),
  hostCreateOpen: z.object({ id, secret, options: gameOptions.optional(), test: z.boolean().optional(), lang }),
  hostResume: z.object({ pin, hostToken: s(100) }),
  hostKick: z.object({ playerId: s(64) }),
  hostLock: z.object({ locked: z.boolean() }),
  hostConfetti: z.object({ side: z.enum(['left', 'right']) }),
  pinCheck: z.object({ pin: s(10) }),
  playerJoin: z.object({ pin: s(10), name: s(40).optional(), token: s(100).optional(), avatar: s(16).optional(), team: z.number().int().min(-1).max(8).optional() }),
  playerAnswer: z.object({
    questionIndex: z.number().int().min(0).max(MAX_QUESTIONS),
    answer: answerSchema,
  }),
  playerVote: z.object({ ids: z.array(z.number().int().min(0)).max(10) }),
  playerPower: z.object({ kind: z.enum(['double', 'fifty', 'freeze']) }),
  playerBuzz: z.object({ questionIndex: z.number().int().min(0).max(MAX_QUESTIONS) }),
  hostJudge: z.object({ correct: z.boolean() }),
  tvWatch: z.object({ pin, token: s(100) }),
};

// ---------- helpers ----------

/** Express middleware: validate req.body, replace it with the parsed (stripped) value, or answer 400. */
export const body =
  <T extends z.ZodType>(schema: T) =>
  (req: Request, res: Response, next: NextFunction) => {
    const r = schema.safeParse(req.body ?? {});
    if (!r.success) return res.status(400).json({ error: 'error.badRequest', issues: r.error.issues.slice(0, 5).map((i) => ({ path: i.path.join('.'), message: i.message })) });
    req.body = r.data;
    next();
  };

/** Parse a socket payload; undefined when invalid. */
export function parsePayload<T extends z.ZodType>(schema: T, payload: unknown): z.infer<T> | undefined {
  const r = schema.safeParse(payload ?? {});
  return r.success ? r.data : undefined;
}
