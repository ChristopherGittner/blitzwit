/**
 * Quizzes without an account: everything is stored on this computer.
 *
 * Browser storage (IndexedDB) is always used. In Chrome and Edge the presenter can also pick a real
 * folder; every quiz is then kept there as one `.blitzwit` file, and changes made to the folder from
 * outside (cloud sync, copied files) are picked up when the library opens.
 */
import { reportToCsv } from '../shared/csv';
import { localMediaNames, LOCAL_PREFIX, mapMedia, MAX_MEDIA_BYTES, mimeOf, sniffAudio, sniffImage } from '../shared/media';
import { randomId, sanitizeQuestion, sanitizeQuiz } from '../shared/quiz';
import type { BankItem, ChallengeSummary, Question, Quiz, QuizSummary, Report, ReportSummary, SoundtrackList, User } from '../shared/types';
import { ApiError, req, session, type EditableQuiz } from './http';
import { BUNDLE_NAME, packBank, packBundle, packQuiz, quizFileName, unpackBank, unpackQuiz, type Unpacked } from './quizfile';

const MODE_KEY = 'bw.mode';
export const isLocal = () => localStorage.getItem(MODE_KEY) === 'local' && !session.get();
export const enterLocal = () => {
  localStorage.setItem(MODE_KEY, 'local');
  void checkUnsaved();
};
export const leaveLocal = () => localStorage.removeItem(MODE_KEY);

export const LOCAL_USER: User = {
  id: 'local',
  username: 'local',
  displayName: '',
  role: 'host',
  disabled: false,
  createdAt: '',
  emailVerified: false,
  hasPassword: false,
  pending: false,
  awaitingApproval: false,
  local: true,
};

// ---------- IndexedDB ----------

interface QuizRec {
  id: string;
  quiz: Quiz;
  /** `updatedAt` of the version that was last written to a file (folder or download). */
  savedVersion?: string;
  /** The file in the chosen folder. */
  file?: { name: string; modified: number };
}
interface MediaRec {
  name: string;
  blob: Blob;
  createdAt: number;
}
interface ReportRec {
  id: string;
  report: Report;
  file?: string;
}
interface ChallengeRec {
  id: string;
  key: string;
}
type Stores = { quizzes: QuizRec; media: MediaRec; bank: BankItem; reports: ReportRec; challenges: ChallengeRec; kv: { key: string; value: unknown } };
type StoreName = keyof Stores;
const KEY_PATHS: Record<StoreName, string> = { quizzes: 'id', media: 'name', bank: 'id', reports: 'id', challenges: 'id', kv: 'key' };

let dbPromise: Promise<IDBDatabase> | undefined;
function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('blitzwit', 1);
    r.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(KEY_PATHS)) r.result.createObjectStore(name, { keyPath });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => {
      dbPromise = undefined;
      reject(new Error('local.noStorage'));
    };
  });
  return dbPromise;
}

async function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const tx = (await db()).transaction(store, mode);
  return new Promise<T>((resolve, reject) => {
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => {
      if (store === 'quizzes' && mode === 'readwrite') void checkUnsaved();
      resolve(r.result as T);
    };
    tx.onabort = tx.onerror = () => reject(new Error(tx.error?.name === 'QuotaExceededError' ? 'local.full' : 'local.noStorage'));
  });
}
const get = <S extends StoreName>(s: S, key: string) => run<Stores[S] | undefined>(s, 'readonly', (o) => o.get(key));
const all = <S extends StoreName>(s: S) => run<Stores[S][]>(s, 'readonly', (o) => o.getAll());
const put = <S extends StoreName>(s: S, v: Stores[S]) => run<void>(s, 'readwrite', (o) => o.put(v));
const del = (s: StoreName, key: string) => run<void>(s, 'readwrite', (o) => o.delete(key));

// ---------- what isn't in a file yet ----------

export interface UnsavedQuiz {
  id: string;
  title: string;
}
/** An empty quiz is nothing to lose, so it never counts as missing a backup. */
const isBackedUp = (r: QuizRec) => r.savedVersion === r.quiz.updatedAt || !r.quiz.questions.length;

/** Kept in memory because the browser doesn't wait for storage when a tab closes. */
let unsaved: UnsavedQuiz[] = [];
let unsavedCheck = 0;
const unsavedListeners = new Set<() => void>();
export const unsavedQuizzes = () => unsaved;
export function onUnsavedChange(fn: () => void): () => void {
  unsavedListeners.add(fn);
  return () => void unsavedListeners.delete(fn);
}
export async function checkUnsaved(): Promise<void> {
  const check = ++unsavedCheck;
  const recs = await all('quizzes').catch(() => []);
  if (check !== unsavedCheck) return;
  unsaved = recs.filter((r) => !isBackedUp(r)).map((r) => ({ id: r.id, title: r.quiz.title }));
  unsavedListeners.forEach((fn) => fn());
}

/** One folder or quiz write at a time, so autosave, sync and delete can't overlap. */
let queue: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => undefined);
  return next;
}

// ---------- media ----------

const urls = new Map<string, string>();

/** The address to show a picture or sound from: `/local/` files become blob URLs, all others stay. */
export const mediaSrc = (url: string | undefined): string | undefined =>
  url?.startsWith(LOCAL_PREFIX) ? urls.get(url.slice(LOCAL_PREFIX.length)) : url;

async function loadMedia(names: string[]): Promise<void> {
  for (const name of names) {
    if (urls.has(name)) continue;
    const m = await get('media', name);
    if (m && !urls.has(name)) urls.set(name, URL.createObjectURL(m.blob));
  }
}

async function addMedia(blob: Blob, ext: string): Promise<string> {
  const name = `${randomId(20)}.${ext}`;
  await put('media', { name, blob: new Blob([blob], { type: mimeOf(name) }), createdAt: Date.now() });
  await loadMedia([name]);
  return LOCAL_PREFIX + name;
}

const MAX_EDGE = 1920;
/** Big photos are scaled down before they are stored: smaller files, faster game start. */
async function shrink(file: Blob, ext: string): Promise<{ blob: Blob; ext: string }> {
  if (ext === 'gif') return { blob: file, ext };
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 500_000) return { blob: file, ext };
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.85));
    if (!out || out.size >= file.size) return { blob: file, ext };
    // Browsers that can't write WebP answer with a PNG.
    return { blob: out, ext: out.type === 'image/webp' ? 'webp' : 'png' };
  } catch {
    return { blob: file, ext };
  }
}

const head = async (f: Blob) => new Uint8Array(await f.slice(0, 16).arrayBuffer());

/** Deletes pictures and sounds nothing uses anymore. A day of grace covers unsaved edits. */
async function cleanMedia(): Promise<void> {
  const used = new Set((await all('quizzes')).flatMap((r) => localMediaNames(r.quiz)));
  for (const b of await all('bank')) localMediaNames(asQuiz(b.question)).forEach((n) => used.add(n));
  for (const m of await all('media')) if (!used.has(m.name) && Date.now() - m.createdAt > 86_400_000) await del('media', m.name);
}
const asQuiz = (q: Question): Quiz => ({ ...sanitizeQuiz({}), questions: [q] });

const blobsOf = async (names: string[]) => {
  const out = new Map<string, Blob>();
  for (const n of names) {
    const m = await get('media', n);
    if (m) out.set(n, m.blob);
  }
  return out;
};

/** Stores the media of an opened file and returns the quiz pointing at it. */
async function adoptMedia(u: Unpacked): Promise<Quiz> {
  const names = new Map<string, string>();
  for (const [name, blob] of u.media) {
    const known = await get('media', name);
    if (known && known.blob.size === blob.size) names.set(name, LOCAL_PREFIX + name);
    else if (!known) {
      await put('media', { name, blob, createdAt: Date.now() });
      names.set(name, LOCAL_PREFIX + name);
    } else names.set(name, await addMedia(blob, name.split('.').pop()!));
  }
  return mapMedia(u.quiz, (url) => (url.startsWith(LOCAL_PREFIX) ? names.get(url.slice(LOCAL_PREFIX.length)) : url));
}

// ---------- the folder ----------

type Perm = { mode: 'readwrite' };
type DirHandle = FileSystemDirectoryHandle & {
  entries(): AsyncIterable<[string, FileSystemHandle]>;
  queryPermission(p: Perm): Promise<PermissionState>;
  requestPermission(p: Perm): Promise<PermissionState>;
};
type PickerWindow = Window & { showDirectoryPicker?: (o: { id: string; mode: 'readwrite'; startIn: 'documents' }) => Promise<DirHandle> };

export type FolderState = { kind: 'unsupported' } | { kind: 'none' } | { kind: 'ask' | 'ready'; name: string };

const folderHandle = async () => (await get('kv', 'folder'))?.value as DirHandle | undefined;
export const folderSupported = () => !!(window as PickerWindow).showDirectoryPicker;

export async function folderState(): Promise<FolderState> {
  if (!folderSupported()) return { kind: 'unsupported' };
  const h = await folderHandle();
  if (!h) return { kind: 'none' };
  return { kind: (await h.queryPermission({ mode: 'readwrite' })) === 'granted' ? 'ready' : 'ask', name: h.name };
}

const readyFolder = async (): Promise<DirHandle | undefined> => {
  const h = await folderHandle();
  return h && (await h.queryPermission({ mode: 'readwrite' })) === 'granted' ? h : undefined;
};

/** Let the presenter pick a folder, then bring folder and browser together. Must run in a click. */
export async function chooseFolder(): Promise<void> {
  let h: DirHandle;
  try {
    h = await (window as PickerWindow).showDirectoryPicker!({ id: 'blitzwit', mode: 'readwrite', startIn: 'documents' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
    throw new Error('local.folderFailed');
  }
  await locked(async () => {
    await put('kv', { key: 'folder', value: h });
    await del('kv', 'bankModified');
    // File names belong to the previous folder.
    for (const r of await all('quizzes')) await put('quizzes', { ...r, file: undefined });
    for (const r of await all('reports')) await put('reports', { ...r, file: undefined });
  });
  await syncFolder();
  await saveAllToFolder();
}

/** Ask again for a folder picked on an earlier visit. Must run in a click. */
export async function reopenFolder(): Promise<void> {
  const h = await folderHandle();
  if (h && (await h.requestPermission({ mode: 'readwrite' })) === 'granted') await syncFolder();
}

async function exists(dir: DirHandle, name: string): Promise<File | undefined> {
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch (e) {
    if ((e as Error).name === 'NotFoundError') return undefined;
    throw e;
  }
}

async function writeFile(dir: FileSystemDirectoryHandle, name: string, data: Blob): Promise<number> {
  const fh = await dir.getFileHandle(name, { create: true });
  // The browser writes to a temporary file first and swaps it in on close().
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
  return (await fh.getFile()).lastModified;
}

async function freeName(dir: DirHandle, wanted: string): Promise<string> {
  const [, stem, ext] = /^(.*?)(\.[^.]+)$/.exec(wanted)!;
  let name = wanted;
  for (let i = 2; await exists(dir, name); i++) name = `${stem} (${i})${ext}`;
  return name;
}

/** Adds the version found in a file as a second quiz, so neither version is lost. */
async function keepOther(dir: DirHandle, file: File): Promise<void> {
  const other = await adoptMedia(await unpackQuiz(file));
  const quiz = { ...other, id: randomId(), title: `${other.title.slice(0, 114)} (2)` };
  await put('quizzes', { id: quiz.id, quiz });
  await writeQuiz(dir, { id: quiz.id, quiz });
}

async function writeQuiz(dir: DirHandle, rec: QuizRec): Promise<void> {
  let old = rec.file;
  if (old) {
    const now = await exists(dir, old.name);
    if (!now) old = undefined;
    else if (now.lastModified !== old.modified) await keepOther(dir, now);
  }
  const wanted = quizFileName(rec.quiz.title);
  const stem = (n: string) => n.replace(/( \(\d+\))?\.blitzwit$/, '').toLowerCase();
  const name = old && stem(old.name) === stem(wanted) ? old.name : await freeName(dir, wanted);
  const modified = await writeFile(dir, name, await packQuiz(rec.quiz, await blobsOf(localMediaNames(rec.quiz))));
  if (old && old.name !== name) await dir.removeEntry(old.name).catch(() => undefined);
  // The quiz may have been edited again while the file was written.
  const cur = await get('quizzes', rec.id);
  if (cur) await put('quizzes', { ...cur, file: { name, modified }, savedVersion: rec.quiz.updatedAt });
}

/** Writes every quiz, report and the question bank that isn't in the folder yet. */
export const saveAllToFolder = () =>
  locked(async () => {
    const dir = await readyFolder();
    if (!dir) return;
    for (const r of await all('quizzes')) if (!r.file || r.savedVersion !== r.quiz.updatedAt) await writeQuiz(dir, r);
    for (const r of await all('reports')) if (!r.file) await writeReport(dir, r);
    await writeBank(dir);
  });

/** Picks up what changed in the folder since the last visit, and writes edits that didn't make it there. */
export const syncFolder = () =>
  locked(async () => {
    const dir = await readyFolder();
    if (!dir) return;
    const files = new Map<string, File>();
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'file' && name.endsWith('.blitzwit')) files.set(name, await (h as FileSystemFileHandle).getFile());
    }
    const recs = await all('quizzes');
    for (const r of recs) {
      const f = r.file && files.get(r.file.name);
      if (r.file && !f) {
        // Deleted, renamed or not synced yet: keep the browser copy, marked as not backed up.
        await put('quizzes', { ...r, file: undefined, savedVersion: undefined });
        continue;
      }
      if (!f) continue;
      files.delete(r.file!.name);
      const edited = r.savedVersion !== r.quiz.updatedAt;
      if (f.lastModified !== r.file!.modified && !edited) {
        try {
          const quiz = { ...(await adoptMedia(await unpackQuiz(f))), id: r.id };
          await put('quizzes', { id: r.id, quiz, file: { name: f.name, modified: f.lastModified }, savedVersion: quiz.updatedAt });
        } catch {
          /* half-synced or damaged file: keep our copy and look again next time */
        }
      } else if (edited) await writeQuiz(dir, r).catch(() => undefined);
    }
    for (const f of files.values()) {
      let quiz: Quiz;
      try {
        quiz = await adoptMedia(await unpackQuiz(f));
      } catch {
        continue;
      }
      const known = await get('quizzes', quiz.id);
      const file = { name: f.name, modified: f.lastModified };
      if (known && !known.file && known.quiz.updatedAt <= quiz.updatedAt) {
        await put('quizzes', { id: quiz.id, quiz, file, savedVersion: quiz.updatedAt });
      } else {
        const id = known ? randomId() : quiz.id;
        await put('quizzes', { id, quiz: { ...quiz, id }, file, savedVersion: quiz.updatedAt });
      }
    }
    await syncReports(dir);
    await syncBank(dir);
  });

const REPORTS_DIR = 'reports';
const reportName = (r: Report) => quizFileName(`${r.playedAt.slice(0, 10)} ${r.quizTitle} ${r.id}`).replace(/\.blitzwit$/, '.json');

async function writeReport(dir: DirHandle, rec: ReportRec): Promise<void> {
  const sub = await dir.getDirectoryHandle(REPORTS_DIR, { create: true });
  const file = reportName(rec.report);
  await writeFile(sub, file, new Blob([JSON.stringify(rec.report, null, 2)], { type: 'application/json' }));
  await put('reports', { ...rec, file });
}

const isReport = (r: unknown): r is Report => {
  const x = r as Report;
  return !!x && typeof x.id === 'string' && typeof x.quizTitle === 'string' && typeof x.playedAt === 'string' && Array.isArray(x.players) && Array.isArray(x.questions);
};

async function syncReports(dir: DirHandle): Promise<void> {
  let sub: DirHandle;
  try {
    sub = (await dir.getDirectoryHandle(REPORTS_DIR)) as DirHandle;
  } catch {
    return;
  }
  const known = new Set((await all('reports')).map((r) => r.file));
  for await (const [name, h] of sub.entries()) {
    if (h.kind !== 'file' || !name.endsWith('.json') || known.has(name)) continue;
    try {
      const report: unknown = JSON.parse(await (await (h as FileSystemFileHandle).getFile()).text());
      if (isReport(report)) await put('reports', { id: report.id, report, file: name });
    } catch {
      /* not one of ours */
    }
  }
}

const BANK_FILE = 'question-bank.zip';

async function writeBank(dir: DirHandle): Promise<void> {
  const items = await all('bank');
  if (!items.length && !(await exists(dir, BANK_FILE))) return;
  const names = items.flatMap((i) => localMediaNames(asQuiz(i.question)));
  const modified = await writeFile(dir, BANK_FILE, await packBank(items, await blobsOf(names)));
  await put('kv', { key: 'bankModified', value: modified });
}

/** Adds questions another computer saved to the same folder. */
async function syncBank(dir: DirHandle): Promise<void> {
  const f = await exists(dir, BANK_FILE);
  if (!f || (await get('kv', 'bankModified'))?.value === f.lastModified) return;
  try {
    for (const { item, media } of await unpackBank(f)) {
      if (await get('bank', item.id)) continue;
      const q = await adoptMedia({ quiz: asQuiz(item.question), media });
      await put('bank', { ...item, question: q.questions[0] });
    }
    await put('kv', { key: 'bankModified', value: f.lastModified });
  } catch {
    /* damaged file: keep ours */
  }
}

/** Runs a folder write after the browser copy is safe. A failure only means "not backed up yet". */
async function toFolder(fn: (dir: DirHandle) => Promise<void>): Promise<void> {
  try {
    const dir = await readyFolder();
    if (dir) await fn(dir);
  } catch (e) {
    console.warn('Writing to the folder failed', e);
  }
}

// ---------- hosting: send a temporary copy to the server ----------

export async function sendCopy(quizId: string, onProgress?: (share: number) => void): Promise<{ id: string; secret: string }> {
  const rec = await get('quizzes', quizId);
  if (!rec) throw new Error('error.notFound');
  const blobs = await blobsOf(localMediaNames(rec.quiz));
  // A picture that is missing on this computer must not block the game.
  const quiz = mapMedia(rec.quiz, (u) => (u.startsWith(LOCAL_PREFIX) && !blobs.has(u.slice(LOCAL_PREFIX.length)) ? undefined : u));
  const { shared: _s, ownerId: _o, ...plain } = quiz;
  const files = [...blobs].map(([name, b]) => ({ name, size: b.size }));
  const ticket = await req<{ id: string; secret: string }>('POST', '/api/open/prepare', { quiz: plain, files });
  let done = 0;
  onProgress?.(0);
  for (const [name, blob] of blobs) {
    await req<void>('PUT', `/api/open/${ticket.id}/media/${name}`, blob, 'application/octet-stream', ticket.secret);
    onProgress?.(++done / blobs.size);
  }
  return ticket;
}

// ---------- the same calls as the server API, answered from this computer ----------

const now = () => new Date().toISOString();

async function storeQuiz(quiz: Quiz): Promise<Quiz> {
  void navigator.storage?.persist?.().catch(() => undefined);
  await locked(async () => {
    const old = await get('quizzes', quiz.id);
    const rec = { ...old, id: quiz.id, quiz };
    await put('quizzes', rec);
    await toFolder((dir) => writeQuiz(dir, rec));
  });
  await loadMedia(localMediaNames(quiz));
  return quiz;
}

const quizRec = async (id: string) => {
  const r = await get('quizzes', id);
  if (!r) throw new ApiError(404, 'error.notFound');
  return r;
};

export async function saveLocalReport(report: Report): Promise<void> {
  await locked(async () => {
    const old = await get('reports', report.id);
    if (old && JSON.stringify(old.report) === JSON.stringify(report)) return;
    const rec = { ...old, id: report.id, report };
    await put('reports', rec);
    await toFolder((dir) => writeReport(dir, rec));
  });
}

async function challengeReport(c: ChallengeRec): Promise<Report> {
  const report = await req<Report>('POST', `/api/open/challenges/${c.id}/report`, { key: c.key });
  await saveLocalReport(report);
  return report;
}

/** Fetches challenge results before the server deletes them, and forgets challenges it no longer has. */
export async function collectChallenges(): Promise<ChallengeSummary[]> {
  const mine = await all('challenges');
  const out: ChallengeSummary[] = [];
  for (let i = 0; i < mine.length; i += 100) {
    const items = mine.slice(i, i + 100);
    const found = await req<ChallengeSummary[]>('POST', '/api/open/challenges/status', { items: items.map(({ id, key }) => ({ id, key })) });
    out.push(...found);
    for (const c of items) {
      const s = found.find((x) => x.id === c.id);
      if (!s) await del('challenges', c.id);
      else if (s.playerCount) await challengeReport(c);
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const challengeRec = async (id: string) => {
  const c = await get('challenges', id);
  if (!c) throw new ApiError(404, 'error.notFound');
  return c;
};

async function setBank(fn: () => Promise<void>): Promise<void> {
  await locked(async () => {
    await toFolder(syncBank);
    await fn();
    await toFolder(writeBank);
  });
}

export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

const markExported = (quiz: Quiz) =>
  locked(async () => {
    const rec = await get('quizzes', quiz.id);
    if (rec) await put('quizzes', { ...rec, savedVersion: quiz.updatedAt });
  });

/** Downloads every quiz that isn't in a file yet. Several quizzes come as one zip, which can be imported again. */
export async function exportUnsaved(): Promise<void> {
  const recs = (await all('quizzes')).filter((r) => !isBackedUp(r));
  if (recs.length < 2) {
    if (recs[0]) await localApi.exportQuiz(recs[0].id);
    return;
  }
  const files: { name: string; data: Blob }[] = [];
  for (const { quiz } of recs) files.push({ name: quizFileName(quiz.title), data: await packQuiz(quiz, await blobsOf(localMediaNames(quiz))) });
  download(await packBundle(files), BUNDLE_NAME);
  for (const { quiz } of recs) await markExported(quiz);
}

export const localApi = {
  me: async () => LOCAL_USER,
  logout: async () => leaveLocal(),
  quizzes: async (): Promise<QuizSummary[]> => {
    const recs = await all('quizzes');
    await loadMedia(recs.flatMap((r) => (r.quiz.cover?.startsWith(LOCAL_PREFIX) ? [r.quiz.cover.slice(LOCAL_PREFIX.length)] : [])));
    void cleanMedia().catch(() => undefined);
    return recs
      .map((r) => ({ q: r.quiz, backedUp: isBackedUp(r) }))
      .map(({ q, backedUp }) => ({
        id: q.id,
        title: q.title,
        description: q.description,
        cover: q.cover,
        theme: q.theme,
        questionCount: q.questions.length,
        updatedAt: q.updatedAt,
        ownerName: '',
        mine: true,
        shared: false,
        backedUp,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  quiz: async (id: string): Promise<EditableQuiz> => {
    const { quiz } = await quizRec(id);
    await loadMedia(localMediaNames(quiz));
    return quiz;
  },
  createQuiz: async (q: Partial<Quiz>) => storeQuiz(sanitizeQuiz(q)),
  saveQuiz: async (q: Quiz) => storeQuiz(sanitizeQuiz(q, (await quizRec(q.id)).quiz)),
  duplicateQuiz: async (id: string) => {
    const { quiz } = await quizRec(id);
    return storeQuiz(sanitizeQuiz({ ...quiz, title: `${quiz.title} (2)` }));
  },
  deleteQuiz: (id: string) =>
    locked(async () => {
      const rec = await get('quizzes', id);
      await del('quizzes', id);
      if (rec?.file) await toFolder((dir) => dir.removeEntry(rec.file!.name));
    }),
  importQuiz: async (file: File) => {
    const quiz = await adoptMedia(await unpackQuiz(file));
    // A file that was exported here before comes back as a second quiz, never over the current one.
    const id = (await get('quizzes', quiz.id)) ? randomId() : quiz.id;
    await storeQuiz({ ...quiz, id });
    await locked(async () => {
      const rec = await get('quizzes', id);
      if (rec) await put('quizzes', { ...rec, savedVersion: rec.quiz.updatedAt });
    });
  },
  exportQuiz: async (id: string) => {
    const { quiz } = await quizRec(id);
    download(await packQuiz(quiz, await blobsOf(localMediaNames(quiz))), quizFileName(quiz.title));
    await markExported(quiz);
  },
  upload: async (file: File) => {
    const ext = sniffImage(await head(file));
    if (!ext) throw new Error('error.badImage');
    const small = await shrink(file, ext);
    if (small.blob.size > MAX_MEDIA_BYTES) throw new Error('error.tooLarge');
    return { url: await addMedia(small.blob, small.ext) };
  },
  uploadAudio: async (file: File) => {
    const ext = sniffAudio(await head(file));
    if (!ext) throw new Error('error.badAudio');
    if (file.size > MAX_MEDIA_BYTES) throw new Error('error.tooLarge');
    return { url: await addMedia(file, ext) };
  },
  storage: async () => ({ usedBytes: 0, quotaBytes: 0, quizzes: 0, maxQuizzes: 0 }),
  soundtracks: () => req<SoundtrackList>('GET', '/api/open/soundtracks'),

  bank: async (): Promise<BankItem[]> => {
    const items = await all('bank');
    await loadMedia(items.flatMap((i) => localMediaNames(asQuiz(i.question))));
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  addToBank: async (question: Question, tags: string[]) => {
    const item: BankItem = { id: randomId(12), question: { ...sanitizeQuestion(question), id: randomId() }, tags, createdAt: now() };
    await setBank(() => put('bank', item));
    return item;
  },
  setBankTags: (id: string, tags: string[]) =>
    setBank(async () => {
      const item = await get('bank', id);
      if (item) await put('bank', { ...item, tags: [...new Set(tags)].slice(0, 10) });
    }),
  deleteBankItem: (id: string) => setBank(() => del('bank', id)),

  reports: async (): Promise<ReportSummary[]> =>
    (await all('reports'))
      .map(({ report: r }) => ({
        id: r.id,
        kind: r.kind ?? 'live',
        deadline: r.deadline,
        quizTitle: r.quizTitle,
        playedAt: r.playedAt,
        playerCount: r.players.length,
        questionCount: r.questions.length,
      }))
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt)),
  report: async (id: string): Promise<Report> => {
    const c = await get('challenges', id);
    const fresh = c && (await challengeReport(c).catch(() => undefined));
    const report = fresh ?? (await get('reports', id))?.report;
    if (!report) throw new ApiError(404, 'error.notFound');
    return report;
  },
  deleteReport: (id: string) =>
    locked(async () => {
      const rec = await get('reports', id);
      await del('reports', id);
      if (rec?.file) await toFolder(async (dir) => (await dir.getDirectoryHandle(REPORTS_DIR)).removeEntry(rec.file!));
    }),
  downloadReportCsv: async (id: string) => {
    const r = await localApi.report(id);
    download(new Blob([reportToCsv(r)], { type: 'text/csv;charset=utf-8' }), quizFileName(`${r.quizTitle} ${r.playedAt.slice(0, 10)}`).replace(/\.blitzwit$/, '.csv'));
  },

  challenges: collectChallenges,
  createChallenge: async (quizId: string, deadline: string, onProgress?: (share: number) => void) => {
    const { id, secret } = await sendCopy(quizId, onProgress);
    const c = await req<ChallengeRec>('POST', `/api/open/${id}/challenge`, { secret, deadline });
    await put('challenges', { id: c.id, key: c.key });
    return { id: c.id };
  },
  closeChallenge: async (id: string) => req<void>('POST', `/api/open/challenges/${id}/close`, { key: (await challengeRec(id)).key }),
  deleteChallenge: async (id: string) => {
    await req<void>('POST', `/api/open/challenges/${id}/delete`, { key: (await challengeRec(id)).key });
    await del('challenges', id);
  },
};

/** Deletes everything this browser stores. Files in a chosen folder stay. */
export async function wipeLocal(): Promise<void> {
  await locked(async () => {
    for (const s of Object.keys(KEY_PATHS) as StoreName[]) await run<void>(s, 'readwrite', (o) => o.clear());
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls.clear();
  });
  leaveLocal();
}
