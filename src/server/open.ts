import { createHash, timingSafeEqual } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { LOCAL_PREFIX, MAX_MEDIA_BYTES, localMediaNames, mapMedia, sniffMedia } from '../shared/media.js';
import { randomId } from '../shared/quiz.js';
import type { OpenHostingSettings, Quiz } from '../shared/types.js';
import { StoreError } from './store.js';

const MB = 1024 * 1024;
/** An upload that stalls this long is dropped. */
const PENDING_MS = 5 * 60_000;

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
export const keyMatches = (key: string, hash: string) => timingSafeEqual(Buffer.from(hashKey(key)), Buffer.from(hash));

interface Session {
  id: string;
  secretHash: string;
  quiz: Quiz;
  /** Declared files that have not arrived yet: name -> size. */
  missing: Map<string, number>;
  bytes: number;
  touched: number;
  state: 'pending' | 'game' | 'challenge';
}

/**
 * Temporary copies of quizzes that live on the presenter's computer.
 * Game files are in `live/` (wiped on every start), challenge files in `live-challenges/`.
 */
export class OpenFiles {
  readonly gameDir: string;
  readonly challengeDir: string;
  private sessions = new Map<string, Session>();

  constructor(
    dataDir: string,
    private settings: () => OpenHostingSettings,
  ) {
    this.gameDir = path.join(dataDir, 'live');
    this.challengeDir = path.join(dataDir, 'live-challenges');
  }

  /** `challengeMedia`: folders of challenges that still exist. Everything else is left over and removed. */
  async init(challengeMedia: string[]): Promise<void> {
    await fs.rm(this.gameDir, { recursive: true, force: true });
    await fs.mkdir(this.gameDir, { recursive: true });
    await fs.mkdir(this.challengeDir, { recursive: true });
    for (const id of await fs.readdir(this.challengeDir)) {
      const dir = path.join(this.challengeDir, id);
      if (!challengeMedia.includes(id)) {
        await fs.rm(dir, { recursive: true, force: true });
        continue;
      }
      let bytes = 0;
      for (const f of await fs.readdir(dir)) bytes += (await fs.stat(path.join(dir, f))).size;
      this.sessions.set(id, { id, secretHash: '', quiz: undefined as unknown as Quiz, missing: new Map(), bytes, touched: 0, state: 'challenge' });
    }
  }

  usedBytes(): number {
    let n = 0;
    for (const s of this.sessions.values()) n += s.bytes;
    return n;
  }

  async prepare(quiz: Quiz, files: { name: string; size: number }[]): Promise<{ id: string; secret: string }> {
    const wanted = new Set(localMediaNames(quiz));
    const missing = new Map(files.map((f) => [f.name, f.size]));
    if (wanted.size !== missing.size || [...wanted].some((n) => !missing.has(n))) throw new StoreError('error.badRequest');
    if (files.some((f) => f.size > MAX_MEDIA_BYTES)) throw new StoreError('error.tooLarge');
    const total = files.reduce((n, f) => n + f.size, 0);
    const limits = this.settings();
    if (total > limits.gameMb * MB) throw new StoreError('error.gameTooLarge');
    if (this.usedBytes() + total > limits.totalMb * MB) throw new StoreError('error.serverBusy');
    const id = randomId(20);
    const secret = randomId(32);
    this.sessions.set(id, {
      id,
      secretHash: hashKey(secret),
      quiz: mapMedia(quiz, (u) => (u.startsWith(LOCAL_PREFIX) ? `/live/${id}/${u.slice(LOCAL_PREFIX.length)}` : u)),
      missing,
      bytes: 0,
      touched: Date.now(),
      state: 'pending',
    });
    await fs.mkdir(path.join(this.gameDir, id), { recursive: true });
    return { id, secret };
  }

  private pending(id: string, secret: string): Session {
    const s = this.sessions.get(id);
    if (!s || s.state !== 'pending' || !keyMatches(secret, s.secretHash)) throw new StoreError('error.notFound');
    return s;
  }

  /** Checks before the body is read, so unknown callers can't make the server buffer files. */
  expects(id: string, secret: string, name: string): boolean {
    const s = this.sessions.get(id);
    return !!s && s.state === 'pending' && keyMatches(secret, s.secretHash) && s.missing.has(name);
  }

  async put(id: string, secret: string, name: string, data: Buffer): Promise<void> {
    const s = this.pending(id, secret);
    if (s.missing.get(name) !== data.length || sniffMedia(data) !== name.split('.').pop()) throw new StoreError('error.badMedia');
    if (this.usedBytes() + data.length > this.settings().totalMb * MB) throw new StoreError('error.serverBusy');
    s.missing.delete(name);
    s.bytes += data.length;
    s.touched = Date.now();
    await fs.writeFile(path.join(this.gameDir, id, name), data);
  }

  /** Takes a complete upload for one game. It can't be used again. */
  claimGame(id: string, secret: string): Quiz {
    const s = this.pending(id, secret);
    if (s.missing.size) throw new StoreError('error.badRequest');
    s.state = 'game';
    return s.quiz;
  }

  /** Takes a complete upload for a challenge and moves its files to where they survive a restart. */
  async claimChallenge(id: string, secret: string): Promise<Quiz> {
    const quiz = this.claimGame(id, secret);
    await fs.rename(path.join(this.gameDir, id), path.join(this.challengeDir, id));
    return quiz;
  }

  /** Call once the challenge is saved: from now on its files live as long as the challenge does. */
  confirmChallenge(id: string): void {
    this.sessions.get(id)!.state = 'challenge';
  }

  async drop(id: string): Promise<void> {
    this.sessions.delete(id);
    await fs.rm(path.join(this.gameDir, id), { recursive: true, force: true });
    await fs.rm(path.join(this.challengeDir, id), { recursive: true, force: true });
  }

  async dropStalled(now = Date.now()): Promise<void> {
    for (const s of [...this.sessions.values()]) if (s.state === 'pending' && now - s.touched > PENDING_MS) await this.drop(s.id);
  }

  /** Removes files of challenges that no longer exist (for example deleted by the retention period). */
  async keepChallenges(media: Set<string>): Promise<void> {
    for (const s of [...this.sessions.values()]) if (s.state === 'challenge' && !media.has(s.id)) await this.drop(s.id);
  }
}
