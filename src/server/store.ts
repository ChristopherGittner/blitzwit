import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomId } from '../shared/quiz.js';
import { Stats } from './stats.js';
import type {
  BankItem,
  Question,
  Soundtrack,
  SoundtrackSlot,
  ApiTokenInfo,
  ContentReport,
  Challenge,
  Quiz,
  QuizSummary,
  Report,
  ReportSummary,
  Role,
  StatsSettings,
  User,
} from '../shared/types.js';

const SESSION_DAYS = 30;

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: Role;
  disabled: number;
  created_at: string;
  password_hash: string;
  email: string | null;
  email_verified: number;
  pending: number;
  awaiting_approval: number;
  quota_mb: number | null;
}

export interface PasskeyRow {
  id: string;
  user_id: string;
  public_key: Uint8Array;
  counter: number;
  transports: string;
  name: string;
  created_at: string;
  last_used: string | null;
}

export interface IdentityRow {
  provider: string;
  subject: string;
  user_id: string;
  email: string | null;
  created_at: string;
}

const toUser = (r: UserRow): User => ({
  id: r.id,
  username: r.username,
  displayName: r.display_name,
  role: r.role,
  disabled: !!r.disabled,
  createdAt: r.created_at,
  email: r.email ?? undefined,
  emailVerified: !!r.email_verified,
  hasPassword: !!r.password_hash,
  pending: !!r.pending,
  awaitingApproval: !!r.awaiting_approval,
  quotaMb: r.quota_mb ?? null,
});

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normalizeEmail = (e: unknown): string => String(e ?? '').trim().toLowerCase();

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, saltHex, hashHex] = stored.split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(pw, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const RECOVERY_CODES = 10;
/** 32 characters without 0/O and 1/I, which look alike on paper. */
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** 16 characters = 80 random bits, so a fast hash is enough. */
const newRecoveryCode = () => [...randomBytes(16)].map((b, i) => (i && i % 4 === 0 ? '-' : '') + CODE_CHARS[b % 32]).join('');
/** Dashes, spaces and lower case don't matter when typing a code. */
const recoveryHash = (code: string) => sha256(String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''));

const DUMMY_HASH = hashPassword('timing-equaliser');

export class StoreError extends Error {}

/**
 * SQLite storage (Node's built-in node:sqlite, no native dependency).
 * Quizzes, reports and challenges are JSON documents with indexed metadata columns;
 * uploaded images stay as files next to the database.
 */
export class Store {
  readonly uploadDir: string;
  readonly musicDir: string;
  readonly dbPath: string;
  private db!: DatabaseSync;
  /** Anonymous daily totals. */
  stats!: Stats;

  constructor(readonly dataDir: string) {
    this.uploadDir = path.join(dataDir, 'uploads');
    this.musicDir = path.join(dataDir, 'music');
    this.dbPath = path.join(dataDir, 'blitzwit.db');
  }

  async init(): Promise<void> {
    await fs.mkdir(this.uploadDir, { recursive: true });
    await fs.mkdir(this.musicDir, { recursive: true });
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'host')),
        disabled INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        email TEXT,
        email_verified INTEGER NOT NULL DEFAULT 0,
        pending INTEGER NOT NULL DEFAULT 0,
        awaiting_approval INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS api_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        last_used TEXT
      );
      CREATE TABLE IF NOT EXISTS quizzes (
        id TEXT PRIMARY KEY,
        owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        shared INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        kind TEXT NOT NULL,
        played_at TEXT NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS challenges (
        id TEXT PRIMARY KEY,
        owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS passkeys (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        public_key BLOB NOT NULL,
        counter INTEGER NOT NULL DEFAULT 0,
        transports TEXT NOT NULL DEFAULT '[]',
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_used TEXT
      );
      CREATE TABLE IF NOT EXISTS recovery_codes (
        code_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        confirmed INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS recovery_codes_user ON recovery_codes(user_id);
      CREATE TABLE IF NOT EXISTS identities (
        provider TEXT NOT NULL,
        subject TEXT NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        email TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (provider, subject)
      );
      CREATE TABLE IF NOT EXISTS email_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL,
        email TEXT,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS bank (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        text TEXT NOT NULL,
        tags TEXT NOT NULL DEFAULT '[]',
        data TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS bank_owner ON bank(owner_id);
      CREATE TABLE IF NOT EXISTS soundtracks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slot TEXT NOT NULL,
        file TEXT NOT NULL,
        size INTEGER NOT NULL,
        created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS uploads (
        file TEXT PRIMARY KEY,
        owner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        size INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS uploads_owner ON uploads(owner_id);
      CREATE TABLE IF NOT EXISTS content_reports (
        id TEXT PRIMARY KEY,
        quiz_id TEXT NOT NULL,
        source TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL,
        contact TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS quizzes_owner ON quizzes(owner_id);
      CREATE INDEX IF NOT EXISTS reports_owner ON reports(owner_id);
      CREATE INDEX IF NOT EXISTS challenges_owner ON challenges(owner_id);
    `);
    this.db.prepare(`INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '2')`).run();
    // v0.2.0 databases lack the email columns.
    const cols = (this.db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
    if (!cols.includes('email')) {
      this.db.exec(`
        ALTER TABLE users ADD COLUMN email TEXT;
        ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE users ADD COLUMN pending INTEGER NOT NULL DEFAULT 0;
      `);
      this.db.prepare(`UPDATE meta SET value = '2' WHERE key = 'schema_version'`).run();
    }
    if (!cols.includes('awaiting_approval')) this.db.exec('ALTER TABLE users ADD COLUMN awaiting_approval INTEGER NOT NULL DEFAULT 0');
    // NULL = the server default, 0 = unlimited.
    if (!cols.includes('quota_mb')) this.db.exec('ALTER TABLE users ADD COLUMN quota_mb INTEGER');
    // Reports about quizzes that are not stored here (open hosting) carry their own copy of the text.
    const reportCols = (this.db.prepare('PRAGMA table_info(content_reports)').all() as { name: string }[]).map((c) => c.name);
    if (!reportCols.includes('content')) {
      this.db.exec(`ALTER TABLE content_reports ADD COLUMN content TEXT; ALTER TABLE content_reports ADD COLUMN ref TEXT;`);
    }
    this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email COLLATE NOCASE)');
    this.stats = new Stats(this.db, this.getSetting<StatsSettings>('stats')?.enabled ?? true);
  }

  close(): void {
    this.stats.close();
    this.db.close();
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  // ---------- users ----------

  userCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  }

  /** Accounts that are in use (sign-ups without a confirmed email address don't count), and how many are from `day` or later. */
  accountCounts(day: string): { total: number; new: number } {
    return this.db.prepare('SELECT COUNT(*) AS total, COUNT(CASE WHEN created_at >= ? THEN 1 END) AS new FROM users WHERE pending = 0').get(day) as {
      total: number;
      new: number;
    };
  }

  createUser(
    username: string,
    password: string | null,
    role: Role,
    displayName?: string,
    opts: { email?: string; emailVerified?: boolean; pending?: boolean; awaitingApproval?: boolean } = {},
  ): User {
    // Usernames are case-insensitive: stored and looked up in lower case.
    const name = String(username ?? '').trim().toLowerCase();
    if (!/^[\p{L}\p{N}._-]{3,32}$/u.test(name)) throw new StoreError('error.badUsername');
    if (password !== null && (typeof password !== 'string' || password.length < 8)) throw new StoreError('error.weakPassword');
    if (this.db.prepare('SELECT 1 FROM users WHERE username = ?').get(name)) throw new StoreError('error.userExists');
    const email = opts.email ? normalizeEmail(opts.email) : null;
    if (email && !EMAIL_RE.test(email)) throw new StoreError('error.badEmail');
    if (email && this.findUserByEmail(email)) throw new StoreError('error.emailExists');
    const id = randomId(12);
    const display = String(displayName || String(username ?? '').trim()).trim().slice(0, 40) || name;
    this.db
      .prepare(
        'INSERT INTO users (id, username, display_name, password_hash, role, created_at, email, email_verified, pending, awaiting_approval) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        name,
        display,
        password === null ? '' : hashPassword(password),
        role,
        new Date().toISOString(),
        email,
        opts.emailVerified ? 1 : 0,
        opts.pending ? 1 : 0,
        opts.awaitingApproval ? 1 : 0,
      );
    return this.getUser(id)!;
  }

  getUser(id: string): User | undefined {
    const r = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
    return r ? toUser(r) : undefined;
  }

  listUsers(): User[] {
    return (this.db.prepare('SELECT * FROM users ORDER BY username').all() as unknown as UserRow[]).map(toUser);
  }

  /** Admins with a verified address, for notifications. */
  adminEmails(): string[] {
    return (
      this.db.prepare(`SELECT email FROM users WHERE role = 'admin' AND disabled = 0 AND email_verified = 1 AND email IS NOT NULL`).all() as {
        email: string;
      }[]
    ).map((r) => r.email);
  }

  findUserByEmail(email: string): User | undefined {
    const r = this.db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(normalizeEmail(email)) as UserRow | undefined;
    return r ? toUser(r) : undefined;
  }

  /** A free username based on `base` (letters, digits, . _ -). */
  uniqueUsername(base: string): string {
    let stem = String(base ?? '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}._-]+/gu, '')
      .slice(0, 28);
    if (stem.length < 3) stem = `user${stem}`;
    let name = stem;
    for (let i = 2; this.db.prepare('SELECT 1 FROM users WHERE username = ?').get(name); i++) name = `${stem}${i}`;
    return name;
  }

  /** Check a password. Accepts the username or the email address. Pending users are returned too: the caller decides. */
  verifyLogin(login: string, password: string): User | undefined {
    const key = String(login ?? '').trim().toLowerCase();
    const r = (this.db.prepare('SELECT * FROM users WHERE username = ?').get(key) ??
      (key.includes('@') ? this.db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(key) : undefined)) as UserRow | undefined;
    if (!r || !r.password_hash) {
      verifyPassword(String(password), DUMMY_HASH);
      return undefined;
    }
    if (r.disabled || !verifyPassword(String(password), r.password_hash)) return undefined;
    return toUser(r);
  }

  updateUser(
    id: string,
    patch: {
      displayName?: string;
      role?: Role;
      disabled?: boolean;
      password?: string;
      email?: string | null;
      emailVerified?: boolean;
      pending?: boolean;
      awaitingApproval?: boolean;
      /** null = server default, 0 = unlimited. */
      quotaMb?: number | null;
    },
  ): User {
    const u = this.getUser(id);
    if (!u) throw new StoreError('error.notFound');
    const demoting = (patch.role && patch.role !== 'admin') || patch.disabled === true;
    if (u.role === 'admin' && demoting && this.activeAdminCount() <= 1) throw new StoreError('error.lastAdmin');
    if (patch.password !== undefined && (typeof patch.password !== 'string' || patch.password.length < 8)) {
      throw new StoreError('error.weakPassword');
    }
    let email: string | null | undefined;
    if (patch.email !== undefined) {
      email = patch.email ? normalizeEmail(patch.email) : null;
      if (email && !EMAIL_RE.test(email)) throw new StoreError('error.badEmail');
      const other = email ? this.findUserByEmail(email) : undefined;
      if (other && other.id !== id) throw new StoreError('error.emailExists');
    }
    this.tx(() => {
      if (patch.quotaMb !== undefined) {
        const q = patch.quotaMb === null ? null : Math.max(0, Math.min(1_000_000, Math.round(Number(patch.quotaMb) || 0)));
        this.db.prepare('UPDATE users SET quota_mb = ? WHERE id = ?').run(q, id);
      }
      if (email !== undefined && email !== (u.email ?? null)) {
        this.db.prepare('UPDATE users SET email = ?, email_verified = 0 WHERE id = ?').run(email, id);
      }
      if (patch.emailVerified !== undefined) this.db.prepare('UPDATE users SET email_verified = ? WHERE id = ?').run(patch.emailVerified ? 1 : 0, id);
      if (patch.awaitingApproval !== undefined) {
        this.db.prepare('UPDATE users SET awaiting_approval = ? WHERE id = ?').run(patch.awaitingApproval ? 1 : 0, id);
      }
      if (patch.pending !== undefined) this.db.prepare('UPDATE users SET pending = ? WHERE id = ?').run(patch.pending ? 1 : 0, id);
      if (patch.displayName !== undefined) {
        this.db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(String(patch.displayName).trim().slice(0, 40) || u.username, id);
      }
      if (patch.role === 'admin' || patch.role === 'host') this.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(patch.role, id);
      if (patch.disabled !== undefined) {
        this.db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(patch.disabled ? 1 : 0, id);
        if (patch.disabled) this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      }
      if (patch.password !== undefined) {
        this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(patch.password), id);
        this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      }
    });
    return this.getUser(id)!;
  }

  /** Delete a user; their quizzes, reports and challenges go to `transferTo`. */
  deleteUser(id: string, transferTo: string): void {
    const u = this.getUser(id);
    if (!u) return;
    if (u.role === 'admin' && this.activeAdminCount() <= 1) throw new StoreError('error.lastAdmin');
    this.tx(() => {
      for (const table of ['quizzes', 'reports', 'challenges']) {
        this.db.prepare(`UPDATE ${table} SET owner_id = ? WHERE owner_id = ?`).run(transferTo, id);
      }
      this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    });
  }

  /**
   * A user deletes their own account: their quizzes, reports, challenges and saved questions go too
   * (unlike deleteUser, which hands them to an admin). Sessions, tokens, passkeys, recovery codes and logins go as well.
   */
  eraseUser(id: string): void {
    const u = this.getUser(id);
    if (!u) return;
    if (u.role === 'admin' && this.activeAdminCount() <= 1) throw new StoreError('error.lastAdmin');
    this.tx(() => {
      for (const table of ['quizzes', 'reports', 'challenges', 'bank']) {
        this.db.prepare(`DELETE FROM ${table} WHERE owner_id = ?`).run(id);
      }
      for (const table of ['sessions', 'api_tokens', 'passkeys', 'recovery_codes', 'identities', 'email_tokens']) {
        this.db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(id);
      }
      this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    });
  }

  private activeAdminCount(): number {
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0`).get() as { n: number }).n;
  }

  // ---------- sessions & API tokens ----------

  createSession(userId: string): string {
    const token = randomBytes(32).toString('base64url');
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(sha256(token), userId, Date.now() + SESSION_DAYS * 86400_000);
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    return token;
  }

  deleteSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  /** Resolve a session token or an API token ("bw_…") to an active user. */
  userForToken(token: unknown): User | undefined {
    if (typeof token !== 'string' || !token) return undefined;
    let row: UserRow | undefined;
    if (token.startsWith('bw_')) {
      row = this.db
        .prepare('SELECT u.* FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?')
        .get(sha256(token)) as UserRow | undefined;
      if (row) this.db.prepare('UPDATE api_tokens SET last_used = ? WHERE token_hash = ?').run(new Date().toISOString(), sha256(token));
    } else {
      row = this.db
        .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
        .get(sha256(token), Date.now()) as UserRow | undefined;
    }
    if (!row || row.disabled || row.pending || row.awaiting_approval) return undefined;
    return toUser(row);
  }

  createApiToken(userId: string, name: string): { token: string; info: ApiTokenInfo } {
    const token = `bw_${randomBytes(24).toString('base64url')}`;
    const info: ApiTokenInfo = { id: randomId(10), name: String(name ?? '').trim().slice(0, 60) || 'token', createdAt: new Date().toISOString() };
    this.db
      .prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(info.id, userId, info.name, sha256(token), info.createdAt);
    return { token, info };
  }

  listApiTokens(userId: string): ApiTokenInfo[] {
    const rows = this.db
      .prepare('SELECT id, name, created_at, last_used FROM api_tokens WHERE user_id = ? ORDER BY created_at')
      .all(userId) as { id: string; name: string; created_at: string; last_used: string | null }[];
    return rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, lastUsed: r.last_used ?? undefined }));
  }

  deleteApiToken(userId: string, id: string): void {
    this.db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?').run(id, userId);
  }

  // ---------- quizzes ----------

  /** Own quizzes, quizzes shared with all hosts, and (for admins) everything. */
  // ---------- settings ----------

  getSetting<T>(key: string): T | undefined {
    const r = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
    return r ? (JSON.parse(r.value) as T) : undefined;
  }

  setSetting(key: string, value: unknown): void {
    this.db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  }

  // ---------- passkeys ----------

  addPasskey(p: { id: string; userId: string; publicKey: Uint8Array; counter: number; transports: string[]; name: string }): void {
    this.db
      .prepare('INSERT INTO passkeys (id, user_id, public_key, counter, transports, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(p.id, p.userId, p.publicKey, p.counter, JSON.stringify(p.transports), p.name.trim().slice(0, 60) || 'Passkey', new Date().toISOString());
  }

  getPasskey(id: string): PasskeyRow | undefined {
    return this.db.prepare('SELECT * FROM passkeys WHERE id = ?').get(id) as PasskeyRow | undefined;
  }

  listPasskeys(userId: string): PasskeyRow[] {
    return this.db.prepare('SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at').all(userId) as unknown as PasskeyRow[];
  }

  touchPasskey(id: string, counter: number): void {
    this.db.prepare('UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?').run(counter, new Date().toISOString(), id);
  }

  deletePasskey(userId: string, id: string): void {
    this.db.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?').run(id, userId);
  }

  // ---------- recovery codes (for people who lost their passkey) ----------

  /** A new set of single-use codes. It replaces the old one; only hashes are stored. */
  createRecoveryCodes(userId: string): string[] {
    const codes = Array.from({ length: RECOVERY_CODES }, newRecoveryCode);
    this.tx(() => {
      this.db.prepare('DELETE FROM recovery_codes WHERE user_id = ?').run(userId);
      const add = this.db.prepare('INSERT INTO recovery_codes (code_hash, user_id) VALUES (?, ?)');
      for (const c of codes) add.run(recoveryHash(c), userId);
    });
    return codes;
  }

  /** The user says they saved the codes. Until then the next passkey login shows a new set. */
  confirmRecoveryCodes(userId: string): void {
    this.db.prepare('UPDATE recovery_codes SET confirmed = 1 WHERE user_id = ?').run(userId);
  }

  /** Unused codes the user has saved. */
  recoveryCodesLeft(userId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND confirmed = 1').get(userId) as { n: number }).n;
  }

  /** Sign in with a username or email address and a recovery code. The code is used up, except for accounts that may not sign in. */
  useRecoveryCode(login: string, code: string): User | undefined {
    const key = String(login ?? '').trim().toLowerCase();
    const hash = recoveryHash(code);
    const r = this.db
      .prepare('SELECT u.* FROM recovery_codes c JOIN users u ON u.id = c.user_id WHERE c.code_hash = ? AND (u.username = ? OR u.email = ? COLLATE NOCASE)')
      .get(hash, key, key) as UserRow | undefined;
    if (!r) return undefined;
    if (!r.disabled && !r.pending && !r.awaiting_approval) this.db.prepare('DELETE FROM recovery_codes WHERE code_hash = ?').run(hash);
    return toUser(r);
  }

  // ---------- SSO identities ----------

  findIdentity(provider: string, subject: string): IdentityRow | undefined {
    return this.db.prepare('SELECT * FROM identities WHERE provider = ? AND subject = ?').get(provider, subject) as IdentityRow | undefined;
  }

  addIdentity(provider: string, subject: string, userId: string, email: string | null): void {
    this.db
      .prepare('INSERT OR REPLACE INTO identities (provider, subject, user_id, email, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(provider, subject, userId, email, new Date().toISOString());
  }

  listIdentities(userId: string): IdentityRow[] {
    return this.db.prepare('SELECT * FROM identities WHERE user_id = ? ORDER BY created_at').all(userId) as unknown as IdentityRow[];
  }

  deleteIdentity(userId: string, provider: string): void {
    this.db.prepare('DELETE FROM identities WHERE user_id = ? AND provider = ?').run(userId, provider);
  }

  // ---------- email tokens (verification, password reset) ----------

  createEmailToken(userId: string, purpose: 'verify' | 'reset', email: string, hours: number): string {
    const token = randomBytes(24).toString('base64url');
    this.db.prepare('DELETE FROM email_tokens WHERE expires_at < ? OR (user_id = ? AND purpose = ?)').run(Date.now(), userId, purpose);
    this.db
      .prepare('INSERT INTO email_tokens (token_hash, user_id, purpose, email, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(token), userId, purpose, email, Date.now() + hours * 3600_000);
    return token;
  }

  /** Use up a token. Returns the user id and the address it was sent to, or undefined. */
  consumeEmailToken(token: unknown, purpose: 'verify' | 'reset'): { userId: string; email: string } | undefined {
    if (typeof token !== 'string' || !token) return undefined;
    const r = this.db
      .prepare('SELECT user_id, email FROM email_tokens WHERE token_hash = ? AND purpose = ? AND expires_at > ?')
      .get(sha256(token), purpose, Date.now()) as { user_id: string; email: string } | undefined;
    if (!r) return undefined;
    this.db.prepare('DELETE FROM email_tokens WHERE token_hash = ?').run(sha256(token));
    return { userId: r.user_id, email: r.email };
  }

  /** Admin switch, on by default. While it is off, every quiz reads as not shared. */
  sharingEnabled(): boolean {
    return this.getSetting<{ enabled: boolean }>('sharing')?.enabled ?? true;
  }

  listQuizzes(user: User): QuizSummary[] {
    const sharing = this.sharingEnabled();
    const rows = this.db
      .prepare(
        `SELECT q.data, q.owner_id, q.shared, u.display_name AS owner_name FROM quizzes q LEFT JOIN users u ON u.id = q.owner_id
         WHERE q.owner_id = ? OR (q.shared = 1 AND ? = 1) OR ? = 'admin' ORDER BY q.updated_at DESC`,
      )
      .all(user.id, sharing ? 1 : 0, user.role) as { data: string; owner_id: string | null; shared: number; owner_name: string | null }[];
    return rows.map((r) => {
      const q = JSON.parse(r.data) as Quiz;
      return {
        id: q.id,
        title: q.title,
        description: q.description,
        cover: q.cover,
        theme: q.theme ?? 'lagoon',
        questionCount: q.questions.length,
        updatedAt: q.updatedAt,
        ownerName: r.owner_name ?? '–',
        mine: r.owner_id === user.id,
        shared: sharing && !!r.shared,
      };
    });
  }

  getQuiz(id: string): Quiz | undefined {
    const r = this.db.prepare('SELECT data, owner_id, shared FROM quizzes WHERE id = ?').get(id) as
      | { data: string; owner_id: string | null; shared: number }
      | undefined;
    if (!r) return undefined;
    return { ...(JSON.parse(r.data) as Quiz), ownerId: r.owner_id ?? undefined, shared: !!r.shared && this.sharingEnabled() };
  }

  /** While sharing is off, the stored flag stays as it is, so it is back when sharing is turned on again. */
  saveQuiz(quiz: Quiz): void {
    const { ownerId, shared, ...doc } = quiz;
    const sharing = this.sharingEnabled();
    this.db
      .prepare(
        `INSERT INTO quizzes (id, owner_id, title, shared, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, shared = ${sharing ? 'excluded.shared' : 'quizzes.shared'},
           updated_at = excluded.updated_at, data = excluded.data`,
      )
      .run(quiz.id, ownerId ?? null, quiz.title, sharing && shared ? 1 : 0, quiz.updatedAt, JSON.stringify(doc));
  }

  deleteQuiz(id: string): void {
    this.db.prepare('DELETE FROM quizzes WHERE id = ?').run(id);
  }

  quizCount(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM quizzes').get() as { n: number }).n;
  }

  // ---------- reports ----------

  saveReport(report: Report): void {
    const { ownerId, ...doc } = report;
    this.db
      .prepare(
        `INSERT INTO reports (id, owner_id, kind, played_at, data) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      )
      .run(report.id, ownerId ?? null, report.kind ?? 'live', report.playedAt, JSON.stringify(doc));
  }

  getReport(id: string): Report | undefined {
    const r = this.db.prepare('SELECT data, owner_id FROM reports WHERE id = ?').get(id) as
      | { data: string; owner_id: string | null }
      | undefined;
    return r ? { ...(JSON.parse(r.data) as Report), ownerId: r.owner_id ?? undefined } : undefined;
  }

  deleteReport(id: string): void {
    this.db.prepare('DELETE FROM reports WHERE id = ?').run(id);
  }

  listReports(user: User): ReportSummary[] {
    const rows = this.db
      .prepare(`SELECT data FROM reports WHERE owner_id = ? OR ? = 'admin' ORDER BY played_at DESC`)
      .all(user.id, user.role) as { data: string }[];
    return rows.map((row) => {
      const r = JSON.parse(row.data) as Report;
      return {
        id: r.id,
        kind: r.kind ?? 'live',
        deadline: r.deadline,
        quizTitle: r.quizTitle,
        playedAt: r.playedAt,
        playerCount: r.players.length,
        questionCount: r.questions.length,
      };
    });
  }

  /** Retention: drop reports played before `cutoff` and challenges whose deadline passed before it. */
  purgeOlderThan(cutoff: string): { reports: number; challenges: number } {
    const reports = Number(this.db.prepare('DELETE FROM reports WHERE played_at < ?').run(cutoff).changes);
    const challenges = Number(
      this.db.prepare(`DELETE FROM challenges WHERE created_at < ? AND COALESCE(json_extract(data, '$.deadline'), created_at) < ?`).run(cutoff, cutoff).changes,
    );
    return { reports, challenges };
  }

  // ---------- uploads (storage quota) ----------

  addUpload(file: string, ownerId: string, size: number): void {
    this.db.prepare('INSERT OR REPLACE INTO uploads (file, owner_id, size, created_at) VALUES (?, ?, ?, ?)').run(file, ownerId, size, new Date().toISOString());
  }

  /** Bytes of uploaded files this user owns. */
  usedBytes(ownerId: string): number {
    return (this.db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM uploads WHERE owner_id = ?').get(ownerId) as { n: number }).n;
  }

  /** Per user: bytes uploaded and number of quizzes. */
  usageByUser(): Record<string, { bytes: number; quizzes: number }> {
    const out: Record<string, { bytes: number; quizzes: number }> = {};
    for (const r of this.db.prepare('SELECT owner_id AS id, SUM(size) AS n FROM uploads WHERE owner_id IS NOT NULL GROUP BY owner_id').all() as { id: string; n: number }[]) {
      out[r.id] = { bytes: r.n, quizzes: 0 };
    }
    for (const r of this.db.prepare('SELECT owner_id AS id, COUNT(*) AS n FROM quizzes WHERE owner_id IS NOT NULL GROUP BY owner_id').all() as { id: string; n: number }[]) {
      (out[r.id] ??= { bytes: 0, quizzes: 0 }).quizzes = r.n;
    }
    return out;
  }

  quizCountOf(ownerId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM quizzes WHERE owner_id = ?').get(ownerId) as { n: number }).n;
  }

  /**
   * Deletes files in the uploads folder that nothing refers to anymore (quizzes, saved questions,
   * challenges, plus `extra` text such as quizzes in running games). Files younger than `graceMs`
   * stay, because the editor uploads before it saves.
   */
  async cleanupUploads(extra: string[] = [], graceMs = 24 * 3600_000): Promise<{ files: number; bytes: number }> {
    const used = new Set<string>();
    const collect = (text: string) => {
      for (const m of text.matchAll(/\/uploads\/([A-Za-z0-9_-]+\.[a-z0-9]{2,5})/g)) used.add(m[1]);
    };
    for (const table of ['quizzes', 'bank', 'challenges']) {
      for (const r of this.db.prepare(`SELECT data FROM ${table}`).all() as { data: string }[]) collect(r.data);
    }
    extra.forEach(collect);
    let files = 0;
    let bytes = 0;
    const cutoff = Date.now() - graceMs;
    for (const name of await fs.readdir(this.uploadDir)) {
      if (used.has(name)) continue;
      const full = path.join(this.uploadDir, name);
      const st = await fs.stat(full).catch(() => undefined);
      if (!st?.isFile() || st.mtimeMs > cutoff) continue;
      await fs.rm(full, { force: true });
      this.db.prepare('DELETE FROM uploads WHERE file = ?').run(name);
      files++;
      bytes += st.size;
    }
    return { files, bytes };
  }

  /** Sizes on disk: database, uploads, music. */
  async diskUsage(): Promise<{ db: number; uploads: number; music: number }> {
    const dirSize = async (dir: string) => {
      let n = 0;
      for (const f of await fs.readdir(dir)) n += (await fs.stat(path.join(dir, f)).catch(() => undefined))?.size ?? 0;
      return n;
    };
    const dbFile = path.join(path.dirname(this.uploadDir), 'blitzwit.db');
    let db = 0;
    for (const f of [dbFile, `${dbFile}-wal`]) db += (await fs.stat(f).catch(() => undefined))?.size ?? 0;
    return { db, uploads: await dirSize(this.uploadDir), music: await dirSize(this.musicDir) };
  }

  // ---------- content reports ----------

  addContentReport(r: Omit<ContentReport, 'id' | 'createdAt' | 'quizTitle' | 'ownerName'>): void {
    const count = (this.db.prepare('SELECT COUNT(*) AS n FROM content_reports').get() as { n: number }).n;
    if (count >= 5000) throw new StoreError('error.tooManyTries');
    this.db
      .prepare('INSERT INTO content_reports (id, quiz_id, source, reason, details, contact, created_at, content, ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(randomId(12), r.quizId, r.source, r.reason, r.details, r.contact, new Date().toISOString(), r.content ?? null, r.ref ?? null);
  }

  listContentReports(): ContentReport[] {
    const rows = this.db
      .prepare(
        `SELECT r.*, q.title AS quiz_title, u.display_name AS owner_name FROM content_reports r
         LEFT JOIN quizzes q ON q.id = r.quiz_id LEFT JOIN users u ON u.id = q.owner_id ORDER BY r.created_at DESC`,
      )
      .all() as Record<string, string | null>[];
    return rows.map((r) => ({
      id: String(r.id),
      quizId: String(r.quiz_id),
      quizTitle: r.quiz_title ?? '',
      ownerName: r.owner_name ?? '',
      source: r.source === 'challenge' ? 'challenge' : 'live',
      reason: r.reason as ContentReport['reason'],
      details: r.details ?? '',
      contact: r.contact ?? '',
      createdAt: String(r.created_at),
      content: r.content ?? undefined,
      ref: r.ref ?? undefined,
    }));
  }

  deleteContentReport(id: string): void {
    this.db.prepare('DELETE FROM content_reports WHERE id = ?').run(id);
  }

  // ---------- challenges ----------

  saveChallenge(c: Challenge): void {
    const { ownerId, ...doc } = c;
    this.db
      .prepare(
        `INSERT INTO challenges (id, owner_id, created_at, data) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      )
      .run(c.id, ownerId ?? null, c.createdAt, JSON.stringify(doc));
  }

  getChallenge(id: string): Challenge | undefined {
    const r = this.db.prepare('SELECT data, owner_id FROM challenges WHERE id = ?').get(id) as
      | { data: string; owner_id: string | null }
      | undefined;
    return r ? { ...(JSON.parse(r.data) as Challenge), ownerId: r.owner_id ?? undefined } : undefined;
  }

  deleteChallenge(id: string): void {
    this.db.prepare('DELETE FROM challenges WHERE id = ?').run(id);
  }

  /** Challenges started without an account (open hosting). */
  listOpenChallenges(): Challenge[] {
    const rows = this.db.prepare(`SELECT data FROM challenges WHERE owner_id IS NULL AND json_extract(data, '$.open') IS NOT NULL`).all() as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as Challenge);
  }

  listChallenges(user: User): Challenge[] {
    const rows = this.db
      .prepare(`SELECT data, owner_id FROM challenges WHERE owner_id = ? OR ? = 'admin' ORDER BY created_at DESC`)
      .all(user.id, user.role) as { data: string; owner_id: string | null }[];
    return rows.map((r) => ({ ...(JSON.parse(r.data) as Challenge), ownerId: r.owner_id ?? undefined }));
  }
  // ---------- question bank ----------

  addBankItem(userId: string, question: Question, tags: string[]): BankItem {
    const item: BankItem = { id: randomId(12), question, tags: cleanTags(tags), createdAt: new Date().toISOString() };
    this.db
      .prepare('INSERT INTO bank (id, owner_id, type, text, tags, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(item.id, userId, question.type, question.text, JSON.stringify(item.tags), JSON.stringify(question), item.createdAt);
    return item;
  }

  /** Own items (admins: everyone's), newest first, filtered by text and/or tag. */
  listBank(user: User, filter: { q?: string; tag?: string } = {}): BankItem[] {
    const rows = this.db
      .prepare(
        `SELECT b.*, u.display_name AS owner_name FROM bank b LEFT JOIN users u ON u.id = b.owner_id
         WHERE (b.owner_id = ? OR ? = 'admin') ORDER BY b.created_at DESC LIMIT 1000`,
      )
      .all(user.id, user.role) as unknown as BankRow[];
    const q = filter.q?.trim().toLowerCase();
    const tag = filter.tag?.trim().toLowerCase();
    return rows
      .map((r) => ({
        id: r.id,
        question: JSON.parse(r.data) as Question,
        tags: JSON.parse(r.tags) as string[],
        createdAt: r.created_at,
        ownerName: r.owner_id === user.id ? undefined : r.owner_name ?? undefined,
      }))
      .filter((i) => !tag || i.tags.includes(tag))
      .filter((i) => !q || i.question.text.toLowerCase().includes(q) || i.tags.some((t) => t.includes(q)));
  }

  bankOwner(id: string): string | undefined {
    return (this.db.prepare('SELECT owner_id FROM bank WHERE id = ?').get(id) as { owner_id: string } | undefined)?.owner_id;
  }

  setBankTags(id: string, tags: string[]): void {
    this.db.prepare('UPDATE bank SET tags = ? WHERE id = ?').run(JSON.stringify(cleanTags(tags)), id);
  }

  deleteBankItem(id: string): void {
    this.db.prepare('DELETE FROM bank WHERE id = ?').run(id);
  }

  // ---------- soundtracks ----------

  addSoundtrack(t: { id: string; name: string; slot: SoundtrackSlot; file: string; size: number }, userId: string): Soundtrack {
    const createdAt = new Date().toISOString();
    this.db
      .prepare('INSERT INTO soundtracks (id, name, slot, file, size, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(t.id, t.name, t.slot, t.file, t.size, userId, createdAt);
    return this.getSoundtrack(t.id)!;
  }

  listSoundtracks(): Soundtrack[] {
    return (this.db.prepare('SELECT * FROM soundtracks ORDER BY slot, name COLLATE NOCASE').all() as unknown as SoundtrackRow[]).map(soundtrackFromRow);
  }

  getSoundtrack(id: string): Soundtrack | undefined {
    const row = this.db.prepare('SELECT * FROM soundtracks WHERE id = ?').get(id) as unknown as SoundtrackRow | undefined;
    return row && soundtrackFromRow(row);
  }

  updateSoundtrack(id: string, patch: { name: string; slot: SoundtrackSlot }): Soundtrack | undefined {
    this.db.prepare('UPDATE soundtracks SET name = ?, slot = ? WHERE id = ?').run(patch.name, patch.slot, id);
    return this.getSoundtrack(id);
  }

  /** Removes the row and returns the file name to delete, if it existed. */
  deleteSoundtrack(id: string): string | undefined {
    const row = this.db.prepare('SELECT file FROM soundtracks WHERE id = ?').get(id) as { file: string } | undefined;
    if (!row) return undefined;
    this.db.prepare('DELETE FROM soundtracks WHERE id = ?').run(id);
    return row.file;
  }

}

interface BankRow {
  id: string;
  owner_id: string;
  owner_name: string | null;
  tags: string;
  data: string;
  created_at: string;
}

/** Lowercase, trimmed, unique tags without the # people like to type. */
export function cleanTags(tags: string[]): string[] {
  return [...new Set(tags.map((t) => t.replace(/^#/, '').trim().toLowerCase().slice(0, 30)).filter(Boolean))].slice(0, 10);
}

interface SoundtrackRow {
  id: string;
  name: string;
  slot: SoundtrackSlot;
  file: string;
  size: number;
  created_at: string;
}

const soundtrackFromRow = (r: SoundtrackRow): Soundtrack => ({
  id: r.id,
  name: r.name,
  slot: r.slot,
  url: `/music/${r.file}`,
  size: r.size,
  createdAt: r.created_at,
});

/** Who may change / see a stored object. */
export const canEdit = (user: User, ownerId: string | undefined) => user.role === 'admin' || ownerId === user.id;
export const canView = (user: User, ownerId: string | undefined, shared?: boolean) => canEdit(user, ownerId) || !!shared;

export { reportToCsv } from '../shared/csv.js';
