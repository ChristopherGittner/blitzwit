import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer } from 'node:http';
import { performance } from 'node:perf_hooks';
import { promises as fs, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { randomId, sanitizeQuestion, sanitizeQuiz, validateForPlay } from '../shared/quiz.js';
import {
  APP_NAME,
  DEFAULT_OPTIONS,
  type SoundtrackSlot,
  type SoundtrackList,
  type MusicDefaults,
  TEAM_COUNT_MAX,
  type AppConfig,
  type ContentReportReason,
  type LegalPage,
  type LegalSettings,
  LEGAL_PAGES,
  STATS_RANGES,
  DEFAULT_LIMITS,
  type LimitSettings,
  type StorageUsage,
  type GameOptions,
  DEFAULT_OPEN_HOSTING,
  OPEN_RESULT_DAYS,
  type OpenHostingSettings,
  type Report,
  type Quiz,
  type StatsReport,
  type User,
} from '../shared/types.js';
import { Bots } from './bots.js';
import { Game } from './game.js';
import { canEdit, canView, reportToCsv, Store, StoreError } from './store.js';
import { seedSamples } from './seed.js';
import { ChallengeError, Challenges } from './challenge.js';
import { mcpHandler } from './mcp.js';
import { createAuth } from './auth.js';
import { createAi } from './ai.js';
import { hashKey, OpenFiles } from './open.js';
import type { Lang } from '../shared/langs.js';
import { quizAsText, sniffAudio, sniffImage } from '../shared/media.js';
import helmet from 'helmet';
import { randomInt, timingSafeEqual } from 'node:crypto';
import proxyaddr from 'proxy-addr';
import { resolveDefaults, resolveMusic } from './music.js';
import * as V from './schemas.js';

const PORT = Number(process.env.PORT ?? 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? './data');
const VERSION = process.env.npm_package_version ?? '0.5.0';
const here = path.dirname(fileURLToPath(import.meta.url));
// dist/server/server/index.js -> dist/web
const WEB_DIR = process.env.WEB_DIR ?? path.resolve(here, '../../web');

const store = new Store(DATA_DIR);
await store.init();
const { stats } = store;
const challenges = new Challenges(store);
const openSettings = (): OpenHostingSettings => ({ ...DEFAULT_OPEN_HOSTING, ...(store.getSetting<Partial<OpenHostingSettings>>('openHosting') ?? {}) });
const slotOf = (id: string) => store.getSoundtrack(id)?.slot;
const musicDefaults = (): MusicDefaults => resolveDefaults(store.getSetting<Partial<MusicDefaults>>('musicDefaults'), slotOf);
const soundtrackList = (): SoundtrackList => ({ tracks: store.listSoundtracks(), defaults: musicDefaults() });
const openFiles = new OpenFiles(DATA_DIR, openSettings);
await openFiles.init(store.listOpenChallenges().map((c) => c.open!.media));

// Optional bootstrap: create the first admin from env vars (handy for automated deployments).
if (store.userCount() === 0 && process.env.ADMIN_PASSWORD) {
  const admin = store.createUser(process.env.ADMIN_USER ?? 'admin', process.env.ADMIN_PASSWORD, 'admin', 'Admin');
  seedSamples(store, admin.id);
  console.log(`Created admin user "${admin.username}" from ADMIN_USER / ADMIN_PASSWORD.`);
}

// ---------- helpers ----------

type AuthedRequest = Request & { user: User };

const tokenFrom = (req: Request): string | undefined => {
  const h = req.header('authorization');
  return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
};

function requireUser(req: Request, res: Response, next: NextFunction) {
  const user = store.userForToken(tokenFrom(req));
  if (!user) return res.status(401).json({ error: 'error.unauthorized' });
  (req as AuthedRequest).user = user;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if ((req as AuthedRequest).user?.role !== 'admin') return res.status(403).json({ error: 'error.forbidden' });
  next();
}

const wrap =
  (fn: (req: AuthedRequest, res: Response) => unknown | Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve()
      .then(() => fn(req as AuthedRequest, res))
      .catch(next);

/** Simple fixed-window rate limiter keyed by IP. */
function limiter(limit: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return {
    blocked(ip: string) {
      const e = hits.get(ip);
      return !!e && e.reset > Date.now() && e.n >= limit;
    },
    hit(ip: string) {
      const now = Date.now();
      // Forget old entries so many distinct IPs can't grow the map forever.
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
      const e = hits.get(ip);
      if (!e || e.reset < now) hits.set(ip, { n: 1, reset: now + windowMs });
      else e.n++;
    },
  };
}
const loginLimit = limiter(10, 5 * 60_000);
/** Per-account limit, against password spraying from many IPs. */
const accountLimit = limiter(20, 15 * 60_000);
const pinLimit = limiter(15, 60_000);
const ipOf = (req: Request) => req.ip ?? 'unknown';
const auth = createAuth(store, { limiter, ipOf });
const ai = createAi(store);

// --- running a public server: legal pages, retention ---

const EMPTY_TEXT = { en: '', de: '' };
const legalSettings = (): LegalSettings => {
  const s = store.getSetting<Partial<LegalSettings>>('legal') ?? {};
  return {
    pages: Object.fromEntries(LEGAL_PAGES.map((p) => [p, { ...EMPTY_TEXT, ...(s.pages?.[p] ?? {}) }])) as LegalSettings['pages'],
    reportDays: Number.isInteger(s.reportDays) ? Number(s.reportDays) : 0,
  };
};
const legalPagesWithText = () => {
  const s = legalSettings();
  return LEGAL_PAGES.filter((p) => s.pages[p].en.trim() || s.pages[p].de.trim());
};
/** Deletes reports and finished challenges past the retention period (if one is set). */
function purgeOldData() {
  const days = legalSettings().reportDays;
  if (!days) return;
  const n = store.purgeOlderThan(new Date(Date.now() - days * 86_400_000).toISOString());
  if (n.reports || n.challenges) console.log(`Retention: deleted ${n.reports} report(s) and ${n.challenges} challenge(s) older than ${days} days`);
}
purgeOldData();
setInterval(purgeOldData, 3600_000).unref();

// --- storage limits (hosts only; admins are not limited) ---

const limitSettings = (): LimitSettings => ({ ...DEFAULT_LIMITS, ...(store.getSetting<Partial<LimitSettings>>('limits') ?? {}) });
const MB = 1024 * 1024;
const quotaBytes = (user: User) => {
  if (user.role === 'admin') return 0;
  const mb = user.quotaMb ?? limitSettings().quotaMb;
  return mb > 0 ? mb * MB : 0;
};
const quizLimit = (user: User) => (user.role === 'admin' ? 0 : limitSettings().maxQuizzes);
const storageUsage = (user: User): StorageUsage => ({
  usedBytes: store.usedBytes(user.id),
  quotaBytes: quotaBytes(user),
  quizzes: store.quizCountOf(user.id),
  maxQuizzes: quizLimit(user),
});
/** Throws when the user may not create another quiz. */
function assertQuizRoom(user: User) {
  const max = quizLimit(user);
  if (max > 0 && store.quizCountOf(user.id) >= max) throw new StoreError('error.tooManyQuizzes');
}
// Per-user upload rate (rebuilt when the admin changes the number).
let uploadLimiter = { per: -1, lim: limiter(1, 1) };
/** Checks rate and quota before an upload of `size` bytes; returns an error key or undefined. */
function uploadBlocked(user: User, size: number): string | undefined {
  const per = limitSettings().uploadsPerHour;
  if (user.role !== 'admin' && per > 0) {
    if (uploadLimiter.per !== per) uploadLimiter = { per, lim: limiter(per, 3600_000) };
    if (uploadLimiter.lim.blocked(user.id)) return 'error.tooManyUploads';
    uploadLimiter.lim.hit(user.id);
  }
  const quota = quotaBytes(user);
  if (quota > 0 && store.usedBytes(user.id) + size > quota) return 'error.quotaFull';
  return undefined;
}

/** Deletes uploaded files nothing uses anymore. Runs a few minutes after start, then daily. */
async function cleanupUploads() {
  try {
    const running = [...games.values()].map((g) => JSON.stringify(g.quiz));
    const n = await store.cleanupUploads(running);
    if (n.files) console.log(`Storage: deleted ${n.files} unused upload(s), ${(n.bytes / MB).toFixed(1)} MB`);
  } catch (e) {
    console.error('Upload cleanup failed', e);
  }
}
setTimeout(() => void cleanupUploads(), 5 * 60_000).unref();
setInterval(() => void cleanupUploads(), 24 * 3600_000).unref();
/** AI calls cost money: per-user cap. */
const aiLimit = limiter(20, 60 * 60_000);

// ---------- http ----------

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? true : process.env.TRUST_PROXY);
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // React sets inline style attributes (colours, positions); no inline <style> or scripts.
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Quiz images may be external http(s) links.
        imgSrc: ["'self'", 'data:', 'blob:', 'https:', 'http:'],
        // blob: = sounds of quizzes stored on the presenter's own computer.
        mediaSrc: ["'self'", 'blob:', 'https:', 'http:'],
        // Vite inlines the small font files as data: URLs.
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameSrc: ['https://www.youtube-nocookie.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    // HSTS only makes sense over HTTPS; set it at your reverse proxy (see README).
    strictTransportSecurity: false,
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'same-origin' },
  }),
);
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  next();
});

// Only the time and whether it failed, not the address. Requests that send files or wait for an AI
// provider take as long as the other side needs, so response times only cover GET.
app.use((req, res, next) => {
  const start = performance.now();
  const timed = req.method === 'GET' && req.path.startsWith('/api/');
  res.on('finish', () => {
    if (res.statusCode >= 500) stats.add('errors');
    if (!timed) return;
    stats.add('api.requests');
    stats.add('api.ms', performance.now() - start);
  });
  next();
});

app.get('/api/config', (_req, res) => {
  const cfg: AppConfig = { name: APP_NAME, needsSetup: store.userCount() === 0, version: VERSION, auth: auth.publicConfig(), publicUrl: auth.publicUrl(), ai: ai.ready(), legal: legalPagesWithText(), sharing: store.sharingEnabled(), stats: stats.enabled };
  const open = openSettings();
  if (open.enabled) cfg.open = { gameMb: open.gameMb, challengeDays: open.challengeDays };
  res.json(cfg);
});

// An address for the login that is easy to type.
app.get('/login', (_req, res) => res.redirect('/#/login'));

app.get('/api/health', (_req, res) => res.json({ ok: true, games: games.size }));

// --- auth ---

app.post(
  '/api/setup',
  express.json({ limit: '16kb' }),
  V.body(V.setupSchema),
  wrap((req, res) => {
    if (store.userCount() > 0) return res.status(409).json({ error: 'error.alreadySetUp' });
    const user = store.createUser(req.body?.username, req.body?.password, 'admin', req.body?.displayName);
    seedSamples(store, user.id);
    res.json({ token: store.createSession(user.id), user });
  }),
);

app.post(
  '/api/login',
  express.json({ limit: '16kb' }),
  V.body(V.loginSchema),
  wrap((req, res) => {
    const ip = ipOf(req);
    const account = String(req.body.username).trim().toLowerCase();
    if (loginLimit.blocked(ip) || accountLimit.blocked(account)) return res.status(429).json({ error: 'error.tooManyTries' });
    const user = store.verifyLogin(req.body.username, req.body.password);
    if (!user) {
      loginLimit.hit(ip);
      accountLimit.hit(account);
      return res.status(401).json({ error: 'login.wrong' });
    }
    if (user.pending) return res.status(403).json({ error: 'error.emailNotVerified' });
    if (user.awaitingApproval) return res.status(403).json({ error: 'error.awaitingApproval' });
    res.json({ token: store.createSession(user.id), user });
  }),
);

app.use('/api/auth', auth.publicRoutes);

const api = express.Router();
api.use(requireUser);
api.use(express.json({ limit: '2mb' }));

api.post(
  '/logout',
  wrap((req, res) => {
    const t = tokenFrom(req);
    if (t) store.deleteSession(t);
    res.status(204).end();
  }),
);

api.get('/me', (req, res) => res.json((req as AuthedRequest).user));

api.patch(
  '/me',
  V.body(V.updateMeSchema),
  wrap((req, res) => {
    const { displayName, password, currentPassword } = req.body ?? {};
    // Accounts made by SSO have no password yet and may set one without the old one.
    if (password !== undefined && req.user.hasPassword && !store.verifyLogin(req.user.username, String(currentPassword ?? ''))) {
      return res.status(400).json({ error: 'login.wrong' });
    }
    const user = store.updateUser(req.user.id, { displayName, password });
    res.json({ user, token: password !== undefined ? store.createSession(user.id) : undefined });
  }),
);

api.use('/me', auth.meRoutes);
api.use('/admin', requireAdmin, auth.adminRoutes);

api.get('/me/tokens', wrap((req, res) => res.json(store.listApiTokens(req.user.id))));
api.post('/me/tokens', V.body(V.tokenNameSchema), wrap((req, res) => res.status(201).json(store.createApiToken(req.user.id, req.body?.name))));
api.delete(
  '/me/tokens/:id',
  wrap((req, res) => {
    store.deleteApiToken(req.user.id, String(req.params.id));
    res.status(204).end();
  }),
);

// --- users (admin) ---

api.get('/users', requireAdmin, wrap((_req, res) => res.json(store.listUsers())));
api.post(
  '/users',
  requireAdmin,
  V.body(V.createUserSchema),
  wrap((req, res) => {
    const role = req.body?.role === 'admin' ? 'admin' : 'host';
    const email = req.body?.email ? String(req.body.email) : undefined;
    res
      .status(201)
      .json(store.createUser(req.body?.username, req.body?.password, role, req.body?.displayName, { email, emailVerified: !!email }));
  }),
);
api.patch(
  '/users/:id',
  requireAdmin,
  V.body(V.updateUserSchema),
  wrap((req, res) => {
    const { displayName, role, disabled, password, email, approve, quotaMb } = req.body ?? {};
    if (String(req.params.id) === req.user.id && (disabled === true || role === 'host')) {
      return res.status(400).json({ error: 'error.cantLockYourself' });
    }
    // An admin vouches for addresses they enter; approving a pending sign-up = enabling it.
    const patch: Parameters<Store['updateUser']>[1] = { displayName, role, disabled, password, quotaMb };
    if (email !== undefined) Object.assign(patch, { email: email || null, emailVerified: !!email });
    if (approve === true) patch.awaitingApproval = false;
    res.json(store.updateUser(String(req.params.id), patch));
  }),
);
api.delete(
  '/users/:id',
  requireAdmin,
  wrap((req, res) => {
    if (String(req.params.id) === req.user.id) return res.status(400).json({ error: 'error.cantLockYourself' });
    store.deleteUser(String(req.params.id), req.user.id);
    res.status(204).end();
  }),
);

// --- quizzes ---

const viewableQuiz = (req: AuthedRequest, res: Response): Quiz | undefined => {
  const q = store.getQuiz(String(req.params.id));
  if (!q || !canView(req.user, q.ownerId, q.shared)) {
    res.status(404).json({ error: 'error.notFound' });
    return undefined;
  }
  return q;
};

const editableQuiz = (req: AuthedRequest, res: Response): Quiz | undefined => {
  const q = viewableQuiz(req, res);
  if (q && !canEdit(req.user, q.ownerId)) {
    res.status(403).json({ error: 'error.forbidden' });
    return undefined;
  }
  return q;
};

api.get('/quizzes', wrap((req, res) => res.json(store.listQuizzes(req.user))));

// --- question bank: reusable questions with tags ---

api.get(
  '/bank',
  wrap((req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : undefined;
    const tag = typeof req.query.tag === 'string' ? req.query.tag.slice(0, 40) : undefined;
    res.json(store.listBank(req.user, { q, tag }));
  }),
);

api.post(
  '/bank',
  V.body(V.bankAddSchema),
  wrap((req, res) => {
    const question = { ...sanitizeQuestion(req.body.question), id: randomId() };
    res.status(201).json(store.addBankItem(req.user.id, question, req.body.tags ?? []));
  }),
);

const bankItemAllowed = (req: AuthedRequest, res: Response): boolean => {
  const owner = store.bankOwner(String(req.params.id));
  if (!owner) {
    res.status(404).json({ error: 'error.notFound' });
    return false;
  }
  if (!canEdit(req.user, owner)) {
    res.status(403).json({ error: 'error.forbidden' });
    return false;
  }
  return true;
};

api.patch(
  '/bank/:id',
  V.body(V.bankTagsSchema),
  wrap((req, res) => {
    if (!bankItemAllowed(req, res)) return;
    store.setBankTags(String(req.params.id), req.body.tags);
    res.status(204).end();
  }),
);

api.delete(
  '/bank/:id',
  wrap((req, res) => {
    if (!bankItemAllowed(req, res)) return;
    store.deleteBankItem(String(req.params.id));
    res.status(204).end();
  }),
);

api.get(
  '/quizzes/:id',
  wrap((req, res) => {
    const q = viewableQuiz(req, res);
    if (q) res.json({ ...q, readOnly: !canEdit(req.user, q.ownerId), ownerName: (q.ownerId && store.getUser(q.ownerId)?.displayName) || '' });
  }),
);

api.post(
  '/quizzes',
  V.body(V.quizSchema),
  wrap((req, res) => {
    assertQuizRoom(req.user);
    const quiz = { ...sanitizeQuiz(req.body), ownerId: req.user.id, shared: store.sharingEnabled() && req.body?.shared === true };
    store.saveQuiz(quiz);
    res.status(201).json(quiz);
  }),
);

api.put(
  '/quizzes/:id',
  V.body(V.quizSchema),
  wrap((req, res) => {
    const existing = editableQuiz(req, res);
    if (!existing) return;
    const quiz = {
      ...sanitizeQuiz(req.body, existing),
      ownerId: existing.ownerId,
      shared: store.sharingEnabled() && (typeof req.body?.shared === 'boolean' ? req.body.shared : existing.shared),
    };
    store.saveQuiz(quiz);
    res.json(quiz);
  }),
);

api.post(
  '/quizzes/:id/duplicate',
  wrap((req, res) => {
    const existing = viewableQuiz(req, res);
    if (!existing) return;
    assertQuizRoom(req.user);
    const quiz = { ...sanitizeQuiz({ ...existing, title: `${existing.title} (2)` }), ownerId: req.user.id, shared: false };
    store.saveQuiz(quiz);
    res.status(201).json(quiz);
  }),
);

api.delete(
  '/quizzes/:id',
  wrap((req, res) => {
    if (!editableQuiz(req, res)) return;
    store.deleteQuiz(String(req.params.id));
    res.status(204).end();
  }),
);

// --- reports ---

const ownReport = (req: AuthedRequest, res: Response) => {
  const r = store.getReport(String(req.params.id));
  if (!r || !canEdit(req.user, r.ownerId)) {
    res.status(404).json({ error: 'error.notFound' });
    return undefined;
  }
  return r;
};

api.get('/reports', wrap((req, res) => res.json(store.listReports(req.user))));
api.get(
  '/reports/:id',
  wrap((req, res) => {
    const r = ownReport(req, res);
    if (r) res.json(r);
  }),
);
api.get(
  '/reports/:id/csv',
  wrap((req, res) => {
    const r = ownReport(req, res);
    if (!r) return;
    const name = r.quizTitle.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40) || 'report';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(name)}-${r.playedAt.slice(0, 10)}.csv"`);
    res.send(reportToCsv(r));
  }),
);
api.delete(
  '/reports/:id',
  wrap((req, res) => {
    if (!ownReport(req, res)) return;
    store.deleteReport(String(req.params.id));
    res.status(204).end();
  }),
);

// --- uploads ---

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

api.post(
  '/uploads',
  express.raw({ type: Object.keys(IMAGE_TYPES), limit: '8mb' }),
  wrap(async (req, res) => {
    const ext = IMAGE_TYPES[(req.header('content-type') ?? '').split(';')[0].trim()];
    // Trust the bytes, not the header: the file must really be that image format.
    if (!ext || !Buffer.isBuffer(req.body) || req.body.length === 0 || sniffImage(req.body) !== ext) {
      return res.status(400).json({ error: 'error.badImage' });
    }
    const blocked = uploadBlocked(req.user, req.body.length);
    if (blocked) return res.status(blocked === 'error.quotaFull' ? 413 : 429).json({ error: blocked });
    const file = `${randomId(16)}.${ext}`;
    await fs.writeFile(path.join(store.uploadDir, file), req.body);
    store.addUpload(file, req.user.id, req.body.length);
    res.status(201).json({ url: `/uploads/${file}` });
  }),
);

// --- self-paced challenges (host side) ---

api.get('/challenges', wrap(async (req, res) => res.json(await challenges.list(req.user))));

api.post(
  '/challenges',
  V.body(V.createChallengeSchema),
  wrap(async (req, res) => {
    const quiz = store.getQuiz(String(req.body?.quizId ?? ''));
    if (!quiz || !canView(req.user, quiz.ownerId, quiz.shared)) return res.status(404).json({ error: 'error.notFound' });
    if (validateForPlay(quiz).length > 0) return res.status(400).json({ error: 'error.quizInvalid' });
    const deadline = new Date(String(req.body?.deadline ?? ''));
    if (Number.isNaN(deadline.getTime()) || deadline.getTime() < Date.now() + 60_000) {
      return res.status(400).json({ error: 'error.badDeadline' });
    }
    const c = await challenges.create(quiz, deadline, req.body?.options ?? {}, req.user.id);
    res.status(201).json({ id: c.id, deadline: c.deadline });
  }),
);

api.post(
  '/challenges/:id/close',
  wrap(async (req, res) => {
    await challenges.close(String(req.params.id), req.user);
    res.status(204).end();
  }),
);

api.delete(
  '/challenges/:id',
  wrap(async (req, res) => {
    await challenges.remove(String(req.params.id), req.user);
    res.status(204).end();
  }),
);

// --- self-paced challenges (public player side) ---

const pub = express.Router();
pub.use(express.json({ limit: '20kb' }));
const playRoute =
  (fn: (req: Request) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req)
      .then((out) => res.json(out ?? { ok: true }))
      .catch(next);
pub.get('/legal/:page', (req, res) => {
  const page = String(req.params.page) as LegalPage;
  if (!LEGAL_PAGES.includes(page)) return res.status(404).json({ error: 'error.notFound' });
  res.json(legalSettings().pages[page]);
});
const visitLimit = limiter(300, 60_000);
/** The browser says which page and language it shows. Only the totals are kept. */
pub.post('/visit', V.body(V.visitSchema), (req, res) => {
  const ip = ipOf(req);
  if (stats.enabled && !visitLimit.blocked(ip)) {
    visitLimit.hit(ip);
    if (req.body.lang) stats.add(`lang.${req.body.lang}`);
    if (req.body.page) stats.add(`view.${req.body.page}`);
  }
  res.status(204).end();
});
const contentReportLimit = limiter(5, 60 * 60_000);
pub.post('/report', V.body(V.contentReportSchema), (req, res) => {
  const ip = ipOf(req);
  if (contentReportLimit.blocked(ip)) return res.status(429).json({ error: 'error.tooManyTries' });
  contentReportLimit.hit(ip);
  const b = req.body as { pin?: string; challenge?: string; reason: ContentReportReason; details: string; contact: string; website?: string };
  if (b.website) return res.json({ ok: true }); // honeypot: pretend it worked
  const challenge = b.pin ? undefined : store.getChallenge(b.challenge!);
  const quiz = b.pin ? games.get(b.pin)?.quiz : challenge?.quiz;
  if (!quiz) return res.status(404).json({ error: 'report.gone' });
  // The server forgets quizzes hosted without an account, so the report keeps their text.
  const notStored = b.pin ? openGames.has(b.pin) : !!challenge?.open;
  store.addContentReport({ quizId: quiz.id, ...(notStored ? { content: quizAsText(quiz), ref: b.pin ?? b.challenge } : {}), source: b.pin ? 'live' : 'challenge', reason: b.reason, details: b.details.trim(), contact: b.contact.trim() });
  res.json({ ok: true });
});
pub.get('/challenge/:id', playRoute((req) => challenges.info(String(req.params.id))));
const joinLimit = limiter(30, 10 * 60_000);
pub.post('/challenge/:id/join', (req, res, next) => {
  const ip = ipOf(req);
  if (joinLimit.blocked(ip)) return res.status(429).json({ error: 'error.tooManyTries' });
  joinLimit.hit(ip);
  next();
}, V.body(V.challengeJoinSchema), playRoute((req) => challenges.join(String(req.params.id), req.body?.name, req.body?.avatar)));
pub.post('/challenge/:id/step', V.body(V.challengeStepSchema), playRoute((req) => challenges.step(String(req.params.id), req.body?.token)));
pub.post(
  '/challenge/:id/answer',
  V.body(V.challengeAnswerSchema),
  playRoute((req) => challenges.answer(String(req.params.id), req.body?.token, req.body?.index, req.body?.answer)),
);

app.use('/api/play', pub);

// --- hosting without an account: the quiz stays on the presenter's computer ---

const openApi = express.Router();
const openStartLimit = { per: -1, lim: limiter(1, 1) };
const requireOpen = (_req: Request, res: Response, next: NextFunction) => {
  if (!openSettings().enabled) return res.status(403).json({ error: 'error.openClosed' });
  next();
};
openApi.get('/soundtracks', requireOpen, (_req, res) => res.json(soundtrackList()));

/** Step 1: the quiz itself plus the list of files it needs. */
openApi.post(
  '/prepare',
  requireOpen,
  (req, res, next) => {
    const per = openSettings().gamesPerHour;
    if (openStartLimit.per !== per) Object.assign(openStartLimit, { per, lim: limiter(per, 3600_000) });
    const ip = ipOf(req);
    if (openStartLimit.lim.blocked(ip)) return res.status(429).json({ error: 'error.tooManyOpenGames' });
    openStartLimit.lim.hit(ip);
    next();
  },
  express.json({ limit: '2mb' }),
  V.body(V.openPrepareSchema),
  wrap(async (req, res) => {
    const quiz = sanitizeQuiz(req.body.quiz);
    if (validateForPlay(quiz).length > 0) return res.status(400).json({ error: 'error.quizInvalid' });
    res.status(201).json(await openFiles.prepare(quiz, req.body.files));
  }),
);

/** Step 2: every file, one request each. */
openApi.put(
  '/:id/media/:name',
  requireOpen,
  (req, res, next) => {
    if (!openFiles.expects(String(req.params.id), tokenFrom(req) ?? '', String(req.params.name))) return res.status(404).json({ error: 'error.notFound' });
    next();
  },
  express.raw({ type: () => true, limit: '10mb' }),
  wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'error.badMedia' });
    await openFiles.put(String(req.params.id), tokenFrom(req) ?? '', String(req.params.name), req.body);
    res.status(204).end();
  }),
);

/** Step 3a: a self-paced challenge (step 3b, a live game, is the socket event host:createOpen). */
openApi.post(
  '/:id/challenge',
  requireOpen,
  express.json({ limit: '16kb' }),
  V.body(V.openChallengeSchema),
  wrap(async (req, res) => {
    const days = openSettings().challengeDays;
    const deadline = new Date(req.body.deadline);
    if (Number.isNaN(deadline.getTime()) || deadline.getTime() < Date.now() + 60_000) return res.status(400).json({ error: 'error.badDeadline' });
    // One hour of tolerance for clocks that are a little off.
    if (deadline.getTime() > Date.now() + days * 86_400_000 + 3600_000) return res.status(400).json({ error: 'error.deadlineTooLate' });
    const id = String(req.params.id);
    const quiz = await openFiles.claimChallenge(id, req.body.secret);
    const key = randomId(32);
    const c = await challenges.create(quiz, deadline, req.body.options ?? {}, undefined, { keyHash: hashKey(key), media: id });
    openFiles.confirmChallenge(id);
    res.status(201).json({ id: c.id, key, deadline: c.deadline });
  }),
);

openApi.use('/challenges', express.json({ limit: '32kb' }));
openApi.post(
  '/challenges/status',
  V.body(V.openStatusSchema),
  wrap(async (req, res) => {
    const list = await Promise.all((req.body.items as { id: string; key: string }[]).map((i) => challenges.openStatus(i.id, i.key)));
    res.json(list.filter(Boolean));
  }),
);
openApi.post('/challenges/:id/report', V.body(V.openKeySchema), wrap(async (req, res) => res.json(await challenges.openReport(String(req.params.id), req.body.key))));
openApi.post(
  '/challenges/:id/close',
  V.body(V.openKeySchema),
  wrap(async (req, res) => {
    await challenges.openClose(String(req.params.id), req.body.key);
    res.status(204).end();
  }),
);
openApi.post(
  '/challenges/:id/delete',
  V.body(V.openKeySchema),
  wrap(async (req, res) => {
    await challenges.openRemove(String(req.params.id), req.body.key);
    await sweepOpen();
    res.status(204).end();
  }),
);
app.use('/api/open', openApi);

/** Drops stalled uploads, challenges past their result period, and files nothing uses anymore. */
async function sweepOpen() {
  try {
    await openFiles.dropStalled();
    const cutoff = Date.now() - OPEN_RESULT_DAYS * 86_400_000;
    const media = new Set<string>();
    for (const c of store.listOpenChallenges()) {
      if (new Date(c.deadline).getTime() < cutoff) challenges.dropOpen(c.id);
      else media.add(c.open!.media);
    }
    await openFiles.keepChallenges(media);
  } catch (e) {
    console.error('Cleaning up temporary quizzes failed', e);
  }
}
setInterval(() => void sweepOpen(), 60_000).unref();

app.use('/api', api);

// --- MCP for AI agents ---

// --- soundtracks (admins upload, every signed-in host can pick them) ---

const MAX_SOUNDTRACK_MB = Number(process.env.MAX_SOUNDTRACK_MB) || 25;

const AUDIO_TYPES: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a',
  'audio/webm': 'webm',
};

api.get('/soundtracks', (_req, res) => res.json(soundtrackList()));

api.put('/admin/music-defaults', requireAdmin, V.body(V.musicDefaultsSchema), wrap((req, res) => {
  store.setSetting('musicDefaults', req.body);
  res.json(soundtrackList());
}));

// Short audio clips for "audio" questions; any signed-in host may upload them.
api.post(
  '/uploads/audio',
  express.raw({ type: Object.keys(AUDIO_TYPES), limit: '10mb' }),
  wrap(async (req, res) => {
    const declared = AUDIO_TYPES[(req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()];
    const ext = Buffer.isBuffer(req.body) && req.body.length > 0 ? sniffAudio(req.body) : undefined;
    if (!declared || !ext) return res.status(400).json({ error: 'error.badAudio' });
    const blocked = uploadBlocked(req.user, req.body.length);
    if (blocked) return res.status(blocked === 'error.quotaFull' ? 413 : 429).json({ error: blocked });
    const file = `${randomId(16)}.${ext}`;
    await fs.writeFile(path.join(store.uploadDir, file), req.body);
    store.addUpload(file, req.user.id, req.body.length);
    res.status(201).json({ url: `/uploads/${file}` });
  }),
);

api.post(
  '/admin/soundtracks',
  requireAdmin,
  express.raw({ type: Object.keys(AUDIO_TYPES), limit: `${MAX_SOUNDTRACK_MB}mb` }),
  wrap(async (req, res) => {
    const meta = V.soundtrackMetaSchema.safeParse(req.query);
    if (!meta.success) return res.status(400).json({ error: 'error.badRequest' });
    const declared = AUDIO_TYPES[(req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()];
    // Trust the bytes, not the header. Containers overlap (e.g. .m4a vs .mp4), so only the sniffed type counts.
    const ext = Buffer.isBuffer(req.body) && req.body.length > 0 ? sniffAudio(req.body) : undefined;
    if (!declared || !ext) return res.status(400).json({ error: 'error.badAudio' });
    const id = randomId(16);
    const file = `${id}.${ext}`;
    await fs.writeFile(path.join(store.musicDir, file), req.body);
    const track = store.addSoundtrack(
      { id, name: meta.data.name, slot: meta.data.slot as SoundtrackSlot, file, size: req.body.length },
      (req as AuthedRequest).user.id,
    );
    res.status(201).json(track);
  }),
);

api.patch(
  '/admin/soundtracks/:id',
  requireAdmin,
  V.body(V.soundtrackMetaSchema),
  wrap((req, res) => {
    const track = store.updateSoundtrack(String(req.params.id), req.body as { name: string; slot: SoundtrackSlot });
    if (!track) return res.status(404).json({ error: 'error.notFound' });
    res.json(track);
  }),
);

api.delete(
  '/admin/soundtracks/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const file = store.deleteSoundtrack(String(req.params.id));
    if (!file) return res.status(404).json({ error: 'error.notFound' });
    await fs.rm(path.join(store.musicDir, path.basename(file)), { force: true });
    res.status(204).end();
  }),
);

// --- legal pages, content reports, account deletion ---

api.get('/admin/legal', requireAdmin, wrap((_req, res) => res.json(legalSettings())));
api.put(
  '/admin/legal',
  requireAdmin,
  V.body(V.legalSettingsSchema),
  wrap((req, res) => {
    store.setSetting('legal', req.body);
    purgeOldData();
    res.json(legalSettings());
  }),
);
api.get('/admin/content-reports', requireAdmin, wrap((_req, res) => res.json(store.listContentReports())));
/** Ends the reported game or deletes the reported challenge, for quizzes hosted without an account. */
api.post(
  '/admin/content-reports/:id/stop',
  requireAdmin,
  wrap(async (req, res) => {
    const r = store.listContentReports().find((x) => x.id === String(req.params.id));
    if (!r?.ref) return res.status(404).json({ error: 'error.notFound' });
    // PINs are reused, so check that it is still the same quiz.
    if (r.source === 'live') {
      if (openGames.has(r.ref) && games.get(r.ref)?.quiz.id === r.quizId) endGame(r.ref);
    } else if (store.getChallenge(r.ref)?.open) {
      challenges.dropOpen(r.ref);
      await sweepOpen();
    }
    res.status(204).end();
  }),
);
api.delete(
  '/admin/content-reports/:id',
  requireAdmin,
  wrap((req, res) => {
    store.deleteContentReport(String(req.params.id));
    res.status(204).end();
  }),
);
api.delete(
  '/me',
  V.body(V.deleteMeSchema),
  wrap((req, res) => {
    const u = req.user;
    if (req.body.confirm.trim().toLowerCase() !== u.username.toLowerCase()) return res.status(400).json({ error: 'account.deleteConfirmWrong' });
    if (u.hasPassword && !store.verifyLogin(u.username, String(req.body.password ?? ''))) return res.status(400).json({ error: 'login.wrong' });
    store.eraseUser(u.id);
    res.status(204).end();
  }),
);

// --- storage ---

api.get('/me/storage', wrap((req, res) => res.json(storageUsage(req.user))));
api.get('/admin/limits', requireAdmin, wrap((_req, res) => res.json(limitSettings())));
api.put('/admin/limits', requireAdmin, V.body(V.limitSettingsSchema), wrap((req, res) => {
  store.setSetting('limits', req.body);
  res.json(limitSettings());
}));
api.get('/admin/open-hosting', requireAdmin, wrap((_req, res) => res.json({ settings: openSettings(), usedBytes: openFiles.usedBytes() })));
api.put('/admin/open-hosting', requireAdmin, V.body(V.openHostingSchema), wrap((req, res) => {
  store.setSetting('openHosting', req.body);
  res.json({ settings: openSettings(), usedBytes: openFiles.usedBytes() });
}));
api.get('/admin/sharing', requireAdmin, wrap((_req, res) => res.json({ enabled: store.sharingEnabled() })));
api.put('/admin/sharing', requireAdmin, V.body(V.sharingSchema), wrap((req, res) => {
  store.setSetting('sharing', req.body);
  res.json({ enabled: store.sharingEnabled() });
}));
api.get('/admin/stats-settings', requireAdmin, wrap((_req, res) => res.json({ enabled: stats.enabled })));
api.put('/admin/stats-settings', requireAdmin, V.body(V.statsSettingsSchema), wrap((req, res) => {
  store.setSetting('stats', req.body);
  stats.setEnabled(req.body.enabled);
  res.json({ enabled: stats.enabled });
}));
api.get(
  '/admin/stats',
  requireAdmin,
  wrap(async (req, res) => {
    const range = STATS_RANGES.find((r) => r === Number(req.query.days)) ?? 30;
    const totals = stats.totals(range);
    const disk = await fs.statfs(DATA_DIR);
    const report: StatsReport = {
      ...totals,
      accounts: store.accountCounts(totals.from),
      server: { memory: process.memoryUsage().rss, diskFree: disk.bavail * disk.bsize, diskTotal: disk.blocks * disk.bsize, uptime: process.uptime() },
    };
    res.json(report);
  }),
);
api.get(
  '/admin/storage',
  requireAdmin,
  wrap(async (_req, res) => res.json({ disk: await store.diskUsage(), users: store.usageByUser() })),
);
api.post(
  '/admin/storage/cleanup',
  requireAdmin,
  wrap(async (_req, res) => {
    const running = [...games.values()].map((g) => JSON.stringify(g.quiz));
    res.json(await store.cleanupUploads(running));
  }),
);

// --- AI quiz generator ---

api.get('/admin/ai', requireAdmin, wrap((_req, res) => res.json(ai.masked())));
api.put('/admin/ai', requireAdmin, V.body(V.aiSettingsSchema), wrap((req, res) => res.json(ai.save(req.body))));
api.post(
  '/ai/generate',
  V.body(V.aiGenerateSchema),
  wrap(async (req, res) => {
    assertQuizRoom(req.user);
    if (aiLimit.blocked(req.user.id)) return res.status(429).json({ error: 'ai.err.rateLimited' });
    aiLimit.hit(req.user.id);
    const draft = await ai.generate(req.body);
    const quiz = { ...sanitizeQuiz({ ...draft, theme: req.body.theme }), ownerId: req.user.id, shared: false };
    store.saveQuiz(quiz);
    res.status(201).json(quiz);
  }),
);

app.all('/mcp', express.json({ limit: '2mb' }), (req, res, next) => {
  mcpHandler(store, challenges, auth.publicUrl, assertQuizRoom)(req, res).catch(next);
});

app.use(
  '/uploads',
  express.static(store.uploadDir, {
    maxAge: '30d',
    immutable: true,
    dotfiles: 'deny',
    setHeaders: (res) => res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox"),
  }),
);

// Pictures and sounds of running account-less games and challenges. The folder id is random.
for (const dir of [openFiles.gameDir, openFiles.challengeDir]) {
  app.use(
    '/live',
    express.static(dir, {
      maxAge: '1h',
      dotfiles: 'deny',
      setHeaders: (res) => res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox"),
    }),
  );
}

app.use(
  '/music',
  express.static(store.musicDir, {
    maxAge: '30d',
    immutable: true,
    dotfiles: 'deny',
    setHeaders: (res) => res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox"),
  }),
);

if (existsSync(WEB_DIR)) {
  app.use(express.static(WEB_DIR, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api|socket\.io|uploads|live\/|music|mcp).*/, (_req, res) => res.sendFile(path.join(WEB_DIR, 'index.html')));
}

app.use((err: Error & { type?: string; status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'error.badRequest' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'error.tooLarge' });
  if (err.status && err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'error.badRequest' });
  if (err instanceof StoreError || err instanceof ChallengeError) {
    const status = err.message === 'error.forbidden' ? 403 : err.message === 'error.notFound' ? 404 : 400;
    return res.status(status).json({ error: err.message });
  }
  if (err.message === 'Invalid id') return res.status(404).json({ error: 'error.notFound' });
  console.error(err);
  res.status(500).json({ error: 'error.generic' });
});

// ---------- realtime ----------

const httpServer = createServer(app);
const io = new Server(httpServer, { maxHttpBufferSize: 1e5 });
const games = new Map<string, Game & { ownerId?: string }>();

const MAX_GAMES = Number(process.env.MAX_GAMES ?? 200);
const MAX_GAMES_PER_HOST = 5;
const MAX_SOCKETS_PER_IP = Number(process.env.MAX_SOCKETS_PER_IP ?? 100);
const socketsPerIp = new Map<string, number>();
const gameOwners = new Map<string, string>();
/** The bots of test games, by PIN. */
const gameBots = new Map<string, Bots>();
/** When each running game left the lobby, for its length in the statistics. */
const startedAt = new Map<string, number>();
/** Games hosted without an account: PIN -> temporary files, host address, and the report the host's browser still has to fetch. */
const openGames = new Map<string, { files: string; ip: string; report?: Report }>();
const MAX_OPEN_GAMES_PER_IP = 20;
/** Part of MAX_GAMES that games without an account may use, so they can't lock out the server's own hosts. */
const OPEN_GAMES_SHARE = 0.8;

function newPin(): string {
  for (;;) {
    const pin = String(randomInt(100000, 1000000));
    if (!games.has(pin)) return pin;
  }
}

interface SocketData {
  pin?: string;
  playerId?: string;
  isHost?: boolean;
}

type AckFn = (res: unknown) => void;
const safeAck = (ack: unknown): AckFn => (typeof ack === 'function' ? (ack as AckFn) : () => {});

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function cleanOptions(raw: unknown): GameOptions {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof GameOptions): boolean => (typeof o[k] === 'boolean' ? (o[k] as boolean) : (DEFAULT_OPTIONS[k] as boolean));
  const teamCount = Number(o.teamCount);
  const defaults = musicDefaults();
  return {
    shuffleAnswers: bool('shuffleAnswers'),
    streakBonus: bool('streakBonus'),
    showTextOnDevices: bool('showTextOnDevices'),
    nicknameGenerator: bool('nicknameGenerator'),
    wordFilter: bool('wordFilter'),
    teamMode: bool('teamMode'),
    powerUps: bool('powerUps'),
    battleRoyale: bool('battleRoyale'),
    teamCount: Number.isInteger(teamCount) ? Math.min(Math.max(teamCount, 2), TEAM_COUNT_MAX) : DEFAULT_OPTIONS.teamCount,
    music: resolveMusic(o.music, 'lobby', defaults, slotOf),
    questionMusic: resolveMusic(o.questionMusic, 'question', defaults, slotOf),
    podiumMusic: resolveMusic(o.podiumMusic, 'podium', defaults, slotOf),
  };
}

const countRunning = () => stats.peak('games.peak', [...games.values()].filter((g) => !g.test).length);

/** The host pressed start. Test games are only counted as such, because their players are bots. */
function startGame(game: Game): ReturnType<Game['start']> {
  const res = game.start();
  if (!res.ok) return res;
  if (game.test) {
    stats.add('games.test');
    return res;
  }
  startedAt.set(game.pin, Date.now());
  stats.gameStarted({
    questions: game.questions,
    theme: game.quiz.theme,
    options: game.options,
    players: game.playerCount,
    withAccount: !openGames.has(game.pin),
  });
  return res;
}

function attachGame(pin: string, quiz: Quiz, options: GameOptions, ownerId: string | undefined, botLang?: Lang): Game {
  if (ownerId) gameOwners.set(pin, ownerId);
  const game = new Game(pin, quiz, options, {
    toHost: (view) => {
      io.to(`host:${pin}`).emit('host:state', view);
      // The TV view shows the same screen without host-only secrets.
      io.to(`tv:${pin}`).emit('host:state', { ...view, answerKey: undefined, tvToken: undefined });
      gameBots.get(pin)?.update(view);
    },
    toPlayer: (id, view) => io.to(`player:${pin}:${id}`).emit('player:state', view),
    kick: (id) => {
      io.to(`player:${pin}:${id}`).emit('player:kicked');
      io.in(`player:${pin}:${id}`).socketsLeave(`player:${pin}:${id}`);
    },
    finished: (report) => {
      const start = startedAt.get(pin);
      if (start) stats.gameFinished(Date.now() - start);
      const open = openGames.get(pin);
      if (open) {
        // Not stored here: the presenter's browser keeps it. Sent again if the host page reconnects.
        open.report = report;
        io.to(`host:${pin}`).emit('host:report', report);
        return;
      }
      try {
        store.saveReport({ ...report, ownerId });
      } catch (e) {
        console.error('Saving report failed', e);
      }
    },
  }, !!botLang);
  games.set(pin, game);
  if (botLang) gameBots.set(pin, new Bots(game, botLang));
  else countRunning();
  return game;
}

io.on('connection', (socket: Socket) => {
  const data = socket.data as SocketData;
  // Behind a reverse proxy socket.handshake.address is the proxy; use Express' trust-proxy aware IP when available.
  const sip = proxyaddr(socket.request, app.get('trust proxy fn'));
  const open = (socketsPerIp.get(sip) ?? 0) + 1;
  if (open > MAX_SOCKETS_PER_IP) {
    socket.disconnect(true);
    return;
  }
  socketsPerIp.set(sip, open);
  socket.on('disconnect', () => {
    const n = (socketsPerIp.get(sip) ?? 1) - 1;
    if (n <= 0) socketsPerIp.delete(sip);
    else socketsPerIp.set(sip, n);
  });
  const token = (socket.handshake.auth as Record<string, unknown> | undefined)?.token;
  const ip = sip;

  const hostGame = (): Game | undefined => {
    if (!data.isHost || !data.pin) return undefined;
    return games.get(data.pin);
  };

  socket.on('host:create', async (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    try {
      // Re-check the token: the session may have ended since the socket connected.
      const host = store.userForToken(token);
      if (!host) return reply({ ok: false, error: 'error.unauthorized' });
      const p = V.parsePayload(V.socketSchemas.hostCreate, payload);
      if (!p) return reply({ ok: false, error: 'error.badRequest' });
      const quiz = store.getQuiz(p.quizId);
      if (!quiz || !canView(host, quiz.ownerId, quiz.shared)) return reply({ ok: false, error: 'error.notFound' });
      if (validateForPlay(quiz).length > 0) return reply({ ok: false, error: 'error.quizInvalid' });
      // Caps against one account (or a stolen token) filling the server's memory with games.
      if (games.size >= MAX_GAMES) return reply({ ok: false, error: 'error.serverBusy' });
      // Test games are often left by closing the tab. They shouldn't count until the cleanup finds them.
      for (const g of [...games.values()]) if (g.test && !g.hostConnected && gameOwners.get(g.pin) === host.id) endGame(g.pin);
      if ([...gameOwners.values()].filter((o) => o === host.id).length >= MAX_GAMES_PER_HOST) {
        return reply({ ok: false, error: 'error.tooManyGames' });
      }
      const pin = newPin();
      const game = attachGame(pin, quiz, cleanOptions(p.options), host.id, p.test ? (p.lang ?? 'en') : undefined);
      data.pin = pin;
      data.isHost = true;
      await socket.join(`host:${pin}`);
      reply({ ok: true, pin, hostToken: game.hostToken });
      game.broadcast();
    } catch (e) {
      console.error(e);
      reply({ ok: false, error: 'error.generic' });
    }
  });

  socket.on('host:createOpen', async (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    try {
      if (!openSettings().enabled) return reply({ ok: false, error: 'error.openClosed' });
      const p = V.parsePayload(V.socketSchemas.hostCreateOpen, payload);
      if (!p) return reply({ ok: false, error: 'error.badRequest' });
      if (games.size >= MAX_GAMES || openGames.size >= MAX_GAMES * OPEN_GAMES_SHARE) return reply({ ok: false, error: 'error.serverBusy' });
      if ([...openGames.values()].filter((g) => g.ip === ip).length >= MAX_OPEN_GAMES_PER_IP) return reply({ ok: false, error: 'error.tooManyOpenGames' });
      const quiz = openFiles.claimGame(p.id, p.secret);
      const pin = newPin();
      openGames.set(pin, { files: p.id, ip });
      const game = attachGame(pin, quiz, cleanOptions(p.options), undefined, p.test ? (p.lang ?? 'en') : undefined);
      data.pin = pin;
      data.isHost = true;
      await socket.join(`host:${pin}`);
      reply({ ok: true, pin, hostToken: game.hostToken });
      game.broadcast();
    } catch (e) {
      if (!(e instanceof StoreError)) console.error(e);
      reply({ ok: false, error: e instanceof StoreError ? e.message : 'error.generic' });
    }
  });

  socket.on('host:resume', async (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const p = V.parsePayload(V.socketSchemas.hostResume, payload);
    const game = p && games.get(p.pin);
    if (!p || !game || !sameSecret(p.hostToken, game.hostToken)) return reply({ ok: false, error: 'error.noGame' });
    data.pin = game.pin;
    data.isHost = true;
    game.hostConnected = true;
    await socket.join(`host:${game.pin}`);
    reply({ ok: true });
    const report = openGames.get(game.pin)?.report;
    if (report) socket.emit('host:report', report);
    game.broadcast();
  });

  socket.on('tv:watch', async (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const p = V.parsePayload(V.socketSchemas.tvWatch, payload);
    const game = p && games.get(p.pin);
    if (!p || !game || !sameSecret(p.token, game.tvToken)) return reply({ ok: false, error: 'error.noGame' });
    await socket.join(`tv:${game.pin}`);
    reply({ ok: true });
    game.broadcast();
  });

  socket.on('host:start', (_p: unknown, ack: unknown) => {
    const game = hostGame();
    safeAck(ack)(game ? startGame(game) : { ok: false });
  });
  socket.on('host:next', () => hostGame()?.next());
  socket.on('host:end', () => hostGame()?.endNow());
  socket.on('host:judge', (payload: unknown) => {
    const p = V.parsePayload(V.socketSchemas.hostJudge, payload);
    if (p) hostGame()?.judge(p.correct);
  });
  socket.on('host:kick', (payload: unknown) => {
    const p = V.parsePayload(V.socketSchemas.hostKick, payload);
    if (p) hostGame()?.kick(p.playerId);
  });
  socket.on('host:lock', (payload: unknown) => {
    const p = V.parsePayload(V.socketSchemas.hostLock, payload);
    if (p) hostGame()?.setLocked(p.locked);
  });
  // The confetti cannons on the podium: the TV view fires along.
  socket.on('host:confetti', (payload: unknown) => {
    const p = V.parsePayload(V.socketSchemas.hostConfetti, payload);
    const game = hostGame();
    if (p && game?.phase === 'podium') io.to(`tv:${game.pin}`).volatile.emit('tv:confetti', p);
  });
  socket.on('host:close', () => {
    const g = hostGame();
    if (g) endGame(g.pin);
  });

  const findGame = (pin: unknown, reply: AckFn): Game | undefined => {
    if (pinLimit.blocked(ip)) {
      reply({ ok: false, error: 'error.tooManyTries' });
      return undefined;
    }
    const game = games.get(String(pin ?? ''));
    if (!game) {
      pinLimit.hit(ip);
      reply({ ok: false, error: 'error.noGame' });
    }
    return game;
  };

  socket.on('pin:check', (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const p = V.parsePayload(V.socketSchemas.pinCheck, payload);
    if (!p) return reply({ ok: false, error: 'error.noGame' });
    const game = findGame(p.pin, reply);
    if (!game) return;
    if (game.locked) return reply({ ok: false, error: 'error.locked' });
    reply({
      ok: true,
      nicknameGenerator: game.options.nicknameGenerator,
      teamMode: game.options.teamMode,
      teamCount: game.options.teamCount,
      theme: game.quiz.theme,
    });
  });

  socket.on('player:join', async (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const p = V.parsePayload(V.socketSchemas.playerJoin, payload);
    if (!p) return reply({ ok: false, error: 'error.badRequest' });
    const game = findGame(p.pin, reply);
    if (!game) return;
    const before = game.playerCount;
    const res = game.join({ name: p.name, token: p.token, avatar: p.avatar, team: p.team });
    if (!res.ok) return reply(res);
    // Everyone in the lobby is counted at the start; this is for people who join later.
    if (startedAt.has(game.pin) && game.playerCount > before) stats.add('players');
    data.pin = game.pin;
    data.playerId = res.playerId;
    await socket.join([`player:${game.pin}:${res.playerId}`, `player:${game.pin}`]);
    reply(res);
    game.broadcast();
  });

  socket.on('player:answer', (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const game = data.pin ? games.get(data.pin) : undefined;
    if (!game || !data.playerId) return reply({ ok: false, error: 'error.notInGame' });
    const p = V.parsePayload(V.socketSchemas.playerAnswer, payload);
    if (!p) return reply({ ok: false, error: 'error.badAnswer' });
    reply(game.answer(data.playerId, p.questionIndex, p.answer));
  });

  socket.on('player:power', (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const game = data.pin ? games.get(data.pin) : undefined;
    if (!game || !data.playerId) return reply({ ok: false, error: 'error.notInGame' });
    const p = V.parsePayload(V.socketSchemas.playerPower, payload);
    if (!p) return reply({ ok: false, error: 'error.badRequest' });
    reply(game.usePower(data.playerId, p.kind));
  });

  socket.on('player:buzz', (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const game = data.pin ? games.get(data.pin) : undefined;
    if (!game || !data.playerId) return reply({ ok: false, error: 'error.notInGame' });
    const p = V.parsePayload(V.socketSchemas.playerBuzz, payload);
    if (!p) return reply({ ok: false, error: 'error.badRequest' });
    reply(game.buzz(data.playerId, p.questionIndex));
  });

  socket.on('player:vote', (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const game = data.pin ? games.get(data.pin) : undefined;
    if (!game || !data.playerId) return reply({ ok: false, error: 'error.notInGame' });
    const p = V.parsePayload(V.socketSchemas.playerVote, payload);
    if (!p) return reply({ ok: false, error: 'error.badRequest' });
    reply(game.vote(data.playerId, p.ids));
  });

  socket.on('player:leave', () => {
    const game = data.pin ? games.get(data.pin) : undefined;
    if (game && data.playerId) game.kick(data.playerId);
  });

  socket.on('disconnect', async (reason) => {
    const game = data.pin ? games.get(data.pin) : undefined;
    if (!game) return;
    // Closing the page is not a dropped connection.
    if (reason === 'ping timeout' || reason === 'transport error') stats.add('dropped');
    if (data.isHost) {
      const remaining = await io.in(`host:${game.pin}`).fetchSockets();
      game.hostConnected = remaining.length > 0;
    } else if (data.playerId && game.hasPlayer(data.playerId)) {
      const remaining = await io.in(`player:${game.pin}:${data.playerId}`).fetchSockets();
      if (remaining.length === 0) game.setConnected(data.playerId, false);
    }
  });
});

/** Tells players and TV screens that the game is over, then removes it. */
function endGame(pin: string) {
  io.to(`player:${pin}`).emit('player:closed');
  io.to(`tv:${pin}`).emit('tv:closed');
  closeGame(pin);
}

function closeGame(pin: string) {
  const g = games.get(pin);
  if (!g) return;
  g.dispose();
  gameBots.get(pin)?.stop();
  gameBots.delete(pin);
  startedAt.delete(pin);
  games.delete(pin);
  gameOwners.delete(pin);
  const open = openGames.get(pin);
  openGames.delete(pin);
  if (open) openFiles.drop(open.files).catch((e) => console.error('Deleting temporary files failed', e));
  io.in(`host:${pin}`).socketsLeave(`host:${pin}`);
}

// Clean up abandoned games.
setInterval(() => {
  // Also counts games that run past midnight.
  countRunning();
  const now = Date.now();
  for (const g of games.values()) {
    const idle = now - g.lastActivity;
    if (idle > 3 * 3600_000 || (g.phase === 'podium' && idle > 30 * 60_000) || (!g.hostConnected && idle > 20 * 60_000)) {
      endGame(g.pin);
    }
  }
}, 60_000).unref();

httpServer.listen(PORT, () => {
  const setup = store.userCount() === 0 ? ' — open the web UI to create the admin account' : '';
  console.log(`${APP_NAME} ${VERSION} listening on :${PORT} (data: ${DATA_DIR})${setup}`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    // Open connections can keep the server from closing in time, so save the counts first.
    stats.flush();
    io.close();
    httpServer.close(() => {
      store.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
