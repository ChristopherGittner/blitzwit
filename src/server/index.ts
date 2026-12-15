import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer } from 'node:http';
import { promises as fs, existsSync } from 'node:fs';
import { timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { randomId, sanitizeQuiz, validateForPlay } from '../shared/quiz.js';
import { APP_NAME, DEFAULT_OPTIONS, MUSIC, TEAM_COUNT_MAX, type AppConfig, type GameOptions, type MusicId, type Quiz } from '../shared/types.js';
import { ChallengeError, Challenges } from './challenge.js';
import { Game } from './game.js';
import { reportToCsv, Store } from './store.js';
import { seedIfEmpty } from './seed.js';

const PORT = Number(process.env.PORT ?? 3000);
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? './data');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? '';
const VERSION = process.env.npm_package_version ?? '0.1.0';
const here = path.dirname(fileURLToPath(import.meta.url));
// dist/server/server/index.js -> dist/web
const WEB_DIR = process.env.WEB_DIR ?? path.resolve(here, '../../web');

const store = new Store(DATA_DIR);
await store.init();
await seedIfEmpty(store);
const challenges = new Challenges(store);

// ---------- auth ----------

const digest = (s: string) => createHash('sha256').update(s).digest();
function checkKey(key: unknown): boolean {
  if (!ADMIN_PASSWORD) return true;
  return typeof key === 'string' && timingSafeEqual(digest(key), digest(ADMIN_PASSWORD));
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const key = req.header('x-admin-key') ?? (typeof req.query.key === 'string' ? req.query.key : undefined);
  if (checkKey(key)) return next();
  setTimeout(() => res.status(401).json({ error: 'error.unauthorized' }), 500);
}

// ---------- http ----------

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

app.get('/api/config', (_req, res) => {
  const cfg: AppConfig = { name: APP_NAME, requiresAuth: !!ADMIN_PASSWORD, version: VERSION };
  res.json(cfg);
});

app.post('/api/login', express.json(), (req, res) => {
  if (checkKey(req.body?.key)) return res.json({ ok: true });
  setTimeout(() => res.status(401).json({ ok: false, error: 'error.unauthorized' }), 500);
});

app.get('/api/health', (_req, res) => res.json({ ok: true, games: games.size }));

const admin = express.Router();
admin.use(requireAdmin);
admin.use(express.json({ limit: '2mb' }));

admin.get('/quizzes', wrap(async (_req, res) => res.json(await store.listQuizzes())));

admin.get(
  '/quizzes/:id',
  wrap(async (req, res) => {
    const quiz = await store.getQuiz(String(req.params.id));
    if (!quiz) return res.status(404).json({ error: 'error.notFound' });
    res.json(quiz);
  }),
);

admin.post(
  '/quizzes',
  wrap(async (req, res) => {
    const quiz = sanitizeQuiz(req.body);
    await store.saveQuiz(quiz);
    res.status(201).json(quiz);
  }),
);

admin.put(
  '/quizzes/:id',
  wrap(async (req, res) => {
    const existing = await store.getQuiz(String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'error.notFound' });
    const quiz = sanitizeQuiz(req.body, existing);
    await store.saveQuiz(quiz);
    res.json(quiz);
  }),
);

admin.post(
  '/quizzes/:id/duplicate',
  wrap(async (req, res) => {
    const existing = await store.getQuiz(String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'error.notFound' });
    const quiz = sanitizeQuiz({ ...existing, title: `${existing.title} (2)` });
    await store.saveQuiz(quiz);
    res.status(201).json(quiz);
  }),
);

admin.delete(
  '/quizzes/:id',
  wrap(async (req, res) => {
    await store.deleteQuiz(String(req.params.id));
    res.status(204).end();
  }),
);

admin.get('/reports', wrap(async (_req, res) => res.json(await store.listReports())));

admin.get(
  '/reports/:id',
  wrap(async (req, res) => {
    const r = await store.getReport(String(req.params.id));
    if (!r) return res.status(404).json({ error: 'error.notFound' });
    res.json(r);
  }),
);

admin.get(
  '/reports/:id/csv',
  wrap(async (req, res) => {
    const r = await store.getReport(String(req.params.id));
    if (!r) return res.status(404).json({ error: 'error.notFound' });
    const name = r.quizTitle.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40) || 'report';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}-${r.playedAt.slice(0, 10)}.csv"`);
    res.send(reportToCsv(r));
  }),
);

admin.delete(
  '/reports/:id',
  wrap(async (req, res) => {
    await store.deleteReport(String(req.params.id));
    res.status(204).end();
  }),
);

const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

admin.post(
  '/uploads',
  express.raw({ type: Object.keys(IMAGE_TYPES), limit: '8mb' }),
  wrap(async (req, res) => {
    const ext = IMAGE_TYPES[(req.header('content-type') ?? '').split(';')[0].trim()];
    if (!ext || !Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: 'error.badImage' });
    }
    const file = `${randomId(16)}.${ext}`;
    await fs.writeFile(path.join(store.uploadDir, file), req.body);
    res.status(201).json({ url: `/uploads/${file}` });
  }),
);

// ---------- self-paced challenges ----------

admin.get('/challenges', wrap(async (_req, res) => res.json(await challenges.list())));

admin.post(
  '/challenges',
  wrap(async (req, res) => {
    const quiz = await store.getQuiz(String(req.body?.quizId ?? ''));
    if (!quiz) return res.status(404).json({ error: 'error.notFound' });
    if (validateForPlay(quiz).length > 0) return res.status(400).json({ error: 'error.quizInvalid' });
    const deadline = new Date(String(req.body?.deadline ?? ''));
    if (Number.isNaN(deadline.getTime()) || deadline.getTime() < Date.now() + 60_000) {
      return res.status(400).json({ error: 'error.badDeadline' });
    }
    const c = await challenges.create(quiz, deadline, req.body?.options ?? {});
    res.status(201).json({ id: c.id, deadline: c.deadline });
  }),
);

admin.post(
  '/challenges/:id/close',
  wrap(async (req, res) => {
    await challenges.close(String(req.params.id));
    res.status(204).end();
  }),
);

admin.delete(
  '/challenges/:id',
  wrap(async (req, res) => {
    await challenges.remove(String(req.params.id));
    res.status(204).end();
  }),
);

const pub = express.Router();
pub.use(express.json({ limit: '20kb' }));
const challengeRoute =
  (fn: (req: Request) => Promise<unknown>) => (req: Request, res: Response) =>
    fn(req)
      .then((out) => res.json(out ?? { ok: true }))
      .catch((e) => {
        if (e instanceof ChallengeError) return res.status(400).json({ error: e.message });
        if (e instanceof Error && e.message === 'Invalid id') return res.status(404).json({ error: 'error.notFound' });
        console.error(e);
        res.status(500).json({ error: 'error.generic' });
      });
pub.get('/challenge/:id', challengeRoute((req) => challenges.info(String(req.params.id))));
pub.post('/challenge/:id/join', challengeRoute((req) => challenges.join(String(req.params.id), req.body?.name, req.body?.avatar)));
pub.post('/challenge/:id/step', challengeRoute((req) => challenges.step(String(req.params.id), req.body?.token)));
pub.post(
  '/challenge/:id/answer',
  challengeRoute((req) => challenges.answer(String(req.params.id), req.body?.token, req.body?.index, req.body?.answer)),
);
app.use('/api/play', pub);

app.use('/api', admin);
app.use('/uploads', express.static(store.uploadDir, { maxAge: '30d', immutable: true }));

if (existsSync(WEB_DIR)) {
  app.use(express.static(WEB_DIR, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api|socket\.io|uploads).*/, (_req, res) => res.sendFile(path.join(WEB_DIR, 'index.html')));
}

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'error.generic' });
});

// ---------- realtime ----------

const httpServer = createServer(app);
const io = new Server(httpServer, { maxHttpBufferSize: 1e5 });
const games = new Map<string, Game>();

function newPin(): string {
  for (;;) {
    const pin = String(100000 + Math.floor(Math.random() * 900000));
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

function cleanOptions(raw: unknown): GameOptions {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (k: keyof GameOptions): boolean => (typeof o[k] === 'boolean' ? (o[k] as boolean) : (DEFAULT_OPTIONS[k] as boolean));
  const teamCount = Number(o.teamCount);
  return {
    shuffleAnswers: bool('shuffleAnswers'),
    streakBonus: bool('streakBonus'),
    showTextOnDevices: bool('showTextOnDevices'),
    nicknameGenerator: bool('nicknameGenerator'),
    wordFilter: bool('wordFilter'),
    teamMode: bool('teamMode'),
    teamCount: Number.isInteger(teamCount) ? Math.min(Math.max(teamCount, 2), TEAM_COUNT_MAX) : DEFAULT_OPTIONS.teamCount,
    music: MUSIC.includes(o.music as MusicId) ? (o.music as MusicId) : DEFAULT_OPTIONS.music,
  };
}

// Simple brute-force protection for PIN guessing: max wrong PINs per IP per minute.
const PIN_FAIL_LIMIT = 15;
const pinFails = new Map<string, { count: number; reset: number }>();
function pinBlocked(ip: string): boolean {
  const e = pinFails.get(ip);
  return !!e && e.reset > Date.now() && e.count >= PIN_FAIL_LIMIT;
}
function pinFailed(ip: string): void {
  const now = Date.now();
  const e = pinFails.get(ip);
  if (!e || e.reset < now) pinFails.set(ip, { count: 1, reset: now + 60_000 });
  else e.count++;
}

function attachGame(pin: string, quiz: Quiz, options: GameOptions): Game {
  const game = new Game(pin, quiz, options, {
    toHost: (view) => io.to(`host:${pin}`).emit('host:state', view),
    toPlayer: (id, view) => io.to(`player:${pin}:${id}`).emit('player:state', view),
    kick: (id) => {
      io.to(`player:${pin}:${id}`).emit('player:kicked');
      io.in(`player:${pin}:${id}`).socketsLeave(`player:${pin}:${id}`);
    },
    finished: (report) => {
      store.saveReport(report).catch((e) => console.error('Saving report failed', e));
    },
  });
  games.set(pin, game);
  return game;
}

io.on('connection', (socket: Socket) => {
  const data = socket.data as SocketData;
  const isAdmin = checkKey((socket.handshake.auth as Record<string, unknown> | undefined)?.adminKey);
  const ip = String(socket.handshake.headers['x-forwarded-for'] ?? socket.handshake.address).split(',')[0].trim();

  const hostGame = (): Game | undefined => {
    if (!data.isHost || !data.pin) return undefined;
    return games.get(data.pin);
  };

  socket.on('host:create', async (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    try {
      if (!isAdmin) return reply({ ok: false, error: 'error.unauthorized' });
      const p = (payload ?? {}) as Record<string, unknown>;
      const quiz = await store.getQuiz(String(p.quizId ?? ''));
      if (!quiz) return reply({ ok: false, error: 'error.notFound' });
      if (validateForPlay(quiz).length > 0) return reply({ ok: false, error: 'error.quizInvalid' });
      const pin = newPin();
      const game = attachGame(pin, quiz, cleanOptions(p.options));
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

  socket.on('host:resume', async (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const p = (payload ?? {}) as Record<string, unknown>;
    const game = games.get(String(p.pin ?? ''));
    if (!game || p.hostToken !== game.hostToken) return reply({ ok: false, error: 'error.noGame' });
    data.pin = game.pin;
    data.isHost = true;
    game.hostConnected = true;
    await socket.join(`host:${game.pin}`);
    reply({ ok: true });
    game.broadcast();
  });

  socket.on('host:start', (_p: unknown, ack: unknown) => safeAck(ack)(hostGame()?.start() ?? { ok: false }));
  socket.on('host:next', () => hostGame()?.next());
  socket.on('host:end', () => hostGame()?.endNow());
  socket.on('host:kick', (p: { playerId?: unknown }) => hostGame()?.kick(String(p?.playerId ?? '')));
  socket.on('host:lock', (p: { locked?: unknown }) => hostGame()?.setLocked(p?.locked === true));
  socket.on('host:close', () => {
    const g = hostGame();
    if (!g) return;
    io.to(`player:${g.pin}`).emit('player:closed');
    closeGame(g.pin);
  });

  socket.on('pin:check', (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    if (pinBlocked(ip)) return reply({ ok: false, error: 'error.tooManyTries' });
    const pin = String((payload as Record<string, unknown>)?.pin ?? '');
    const game = games.get(pin);
    if (!game) {
      pinFailed(ip);
      return reply({ ok: false, error: 'error.noGame' });
    }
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
    const p = (payload ?? {}) as Record<string, unknown>;
    if (pinBlocked(ip)) return reply({ ok: false, error: 'error.tooManyTries' });
    const game = games.get(String(p.pin ?? ''));
    if (!game) {
      pinFailed(ip);
      return reply({ ok: false, error: 'error.noGame' });
    }
    const res = game.join({ name: p.name, token: p.token, avatar: p.avatar, team: p.team });
    if (!res.ok) return reply(res);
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
    const p = (payload ?? {}) as Record<string, unknown>;
    reply(game.answer(data.playerId, Number(p.questionIndex), p.answer as never));
  });

  socket.on('player:vote', (payload: unknown, ack: unknown) => {
    const reply = safeAck(ack);
    const game = data.pin ? games.get(data.pin) : undefined;
    if (!game || !data.playerId) return reply({ ok: false, error: 'error.notInGame' });
    reply(game.vote(data.playerId, (payload as Record<string, unknown>)?.ids));
  });

  socket.on('player:leave', () => {
    const game = data.pin ? games.get(data.pin) : undefined;
    if (game && data.playerId) game.kick(data.playerId);
  });

  socket.on('disconnect', async () => {
    const game = data.pin ? games.get(data.pin) : undefined;
    if (!game) return;
    if (data.isHost) {
      const remaining = await io.in(`host:${game.pin}`).fetchSockets();
      game.hostConnected = remaining.length > 0;
    } else if (data.playerId && game.hasPlayer(data.playerId)) {
      const remaining = await io.in(`player:${game.pin}:${data.playerId}`).fetchSockets();
      if (remaining.length === 0) game.setConnected(data.playerId, false);
    }
  });
});

function closeGame(pin: string) {
  const g = games.get(pin);
  if (!g) return;
  g.dispose();
  games.delete(pin);
  io.in(`host:${pin}`).socketsLeave(`host:${pin}`);
}

// Clean up abandoned games.
setInterval(() => {
  const now = Date.now();
  for (const g of games.values()) {
    const idle = now - g.lastActivity;
    if (idle > 3 * 3600_000 || (g.phase === 'podium' && idle > 30 * 60_000) || (!g.hostConnected && idle > 20 * 60_000)) {
      io.to(`player:${g.pin}`).emit('player:closed');
      closeGame(g.pin);
    }
  }
}, 60_000).unref();

httpServer.listen(PORT, () => {
  console.log(`${APP_NAME} ${VERSION} listening on :${PORT} (data: ${DATA_DIR}, auth: ${ADMIN_PASSWORD ? 'on' : 'off'})`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    io.close();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
