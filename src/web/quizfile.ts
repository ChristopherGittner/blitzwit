/** `.blitzwit` files: a zip with `quiz.json` and a `media/` folder. */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { LOCAL_PREFIX, mapMedia, MAX_MEDIA_BYTES, MEDIA_NAME, mimeOf, sniffMedia } from '../shared/media';
import { randomId, sanitizeQuestion, sanitizeQuiz } from '../shared/quiz';
import type { BankItem, Quiz } from '../shared/types';

export interface Unpacked {
  quiz: Quiz;
  /** File name -> content, for every `/local/<name>` the quiz uses. */
  media: Map<string, Blob>;
}

/** Inside the file, media is addressed by its path in the zip. */
const FILE_PREFIX = 'media/';
const MAX_JSON = 5 * 1024 * 1024;
const MAX_TOTAL = 1024 * 1024 * 1024;

/** A title as a file name that works on Windows, macOS and Linux. */
export function quizFileName(title: string): string {
  // eslint-disable-next-line no-control-regex
  const name = title.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '');
  return `${!name || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) ? `quiz ${name}`.trim() : name}.blitzwit`;
}

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

async function pack(doc: string, json: unknown, media: Map<string, Blob>): Promise<Blob> {
  const files: Zippable = { [doc]: [strToU8(JSON.stringify(json, null, 2)), { level: 6 }] };
  // Pictures and sounds are compressed already.
  for (const [name, blob] of media) files[FILE_PREFIX + name] = [await bytes(blob), { level: 0 }];
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

const toFile = (u: string) => (u.startsWith(LOCAL_PREFIX) ? FILE_PREFIX + u.slice(LOCAL_PREFIX.length) : u);
const fromFile = (u: string) => (u.startsWith(FILE_PREFIX) ? LOCAL_PREFIX + u.slice(FILE_PREFIX.length) : u);

export function packQuiz(quiz: Quiz, media: Map<string, Blob>): Promise<Blob> {
  const { ownerId: _o, shared: _s, ...plain } = mapMedia(quiz, toFile);
  return pack('quiz.json', { format: 'blitzwit-quiz', version: 1, quiz: plain }, media);
}

function open(data: Uint8Array, doc: string): { json: Record<string, unknown>; media: Map<string, Blob> } {
  let total = 0;
  const entries = unzipSync(data, {
    // Only what we expect, and never more than we accept (zip bombs).
    filter: (f) => {
      const isDoc = f.name === doc;
      if (!isDoc && !(f.name.startsWith(FILE_PREFIX) && MEDIA_NAME.test(f.name.slice(FILE_PREFIX.length)))) return false;
      total += f.originalSize;
      if (f.originalSize > (isDoc ? MAX_JSON : MAX_MEDIA_BYTES) || total > MAX_TOTAL) throw new Error('error.tooLarge');
      return true;
    },
  });
  if (!entries[doc]) throw new Error('lib.importFailed');
  const media = new Map<string, Blob>();
  for (const [path, content] of Object.entries(entries)) {
    if (path === doc) continue;
    const name = path.slice(FILE_PREFIX.length);
    if (sniffMedia(content) === name.split('.').pop()) media.set(name, new Blob([content as Uint8Array<ArrayBuffer>], { type: mimeOf(name) }));
  }
  return { json: JSON.parse(strFromU8(entries[doc])) as Record<string, unknown>, media };
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const isoDate = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date().toISOString());

/** sanitizeQuiz only knows app URLs, so file paths are translated in the raw JSON first. */
function translate(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(translate);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ['image', 'cover', 'url'].includes(k) && typeof x === 'string' ? fromFile(x) : translate(x)]));
  }
  return v;
}

/** Reads a `.blitzwit` file, or a plain JSON export of older versions. */
export async function unpackQuiz(file: Blob): Promise<Unpacked> {
  const data = await bytes(file);
  const isZip = data[0] === 0x50 && data[1] === 0x4b;
  const { json, media } = isZip ? open(data, 'quiz.json') : { json: { quiz: JSON.parse(strFromU8(data)) }, media: new Map<string, Blob>() };
  const raw = translate(json.quiz) as Record<string, unknown> | undefined;
  if (!raw || !Array.isArray(raw.questions)) throw new Error('lib.importFailed');
  const quiz = sanitizeQuiz(raw);
  if (typeof raw.id === 'string' && ID.test(raw.id)) quiz.id = raw.id;
  quiz.createdAt = isoDate(raw.createdAt);
  quiz.updatedAt = isoDate(raw.updatedAt);
  return { quiz, media };
}

/** Several quizzes in one download: a zip with one `.blitzwit` file each. */
export const BUNDLE_NAME = 'blitzwit-quizzes.zip';

export async function packBundle(quizzes: { name: string; data: Blob }[]): Promise<Blob> {
  const files: Zippable = {};
  const taken = new Set<string>();
  for (const { name, data } of quizzes) {
    const stem = name.replace(/\.blitzwit$/, '');
    let free = name;
    for (let i = 2; taken.has(free.toLowerCase()); i++) free = `${stem} (${i}).blitzwit`;
    taken.add(free.toLowerCase());
    files[free] = [await bytes(data), { level: 0 }];
  }
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

/** The quiz files in a bundle, or the file itself when it is a single quiz. */
export async function splitBundle(file: File): Promise<File[]> {
  const data = await bytes(file);
  if (data[0] !== 0x50 || data[1] !== 0x4b) return [file];
  let total = 0;
  const entries = unzipSync(data, {
    filter: (f) => {
      if (!/^[^/]+\.blitzwit$/.test(f.name)) return false;
      total += f.originalSize;
      if (total > MAX_TOTAL) throw new Error('error.tooLarge');
      return true;
    },
  });
  const quizzes = Object.entries(entries).map(([name, content]) => new File([content as Uint8Array<ArrayBuffer>], name));
  return quizzes.length ? quizzes : [file];
}

export const packBank = (items: BankItem[], media: Map<string, Blob>) =>
  pack('bank.json', { format: 'blitzwit-bank', version: 1, items: items.map((i) => ({ ...i, question: mapMedia({ ...sanitizeQuiz({}), questions: [i.question] }, toFile).questions[0] })) }, media);

export async function unpackBank(file: Blob): Promise<{ item: BankItem; media: Map<string, Blob> }[]> {
  const { json, media } = open(await bytes(file), 'bank.json');
  return (Array.isArray(json.items) ? json.items : []).map((x: unknown) => {
    const i = translate(x) as Record<string, unknown>;
    const item: BankItem = {
      id: typeof i.id === 'string' && ID.test(i.id) ? i.id : randomId(12),
      question: sanitizeQuestion(i.question),
      tags: (Array.isArray(i.tags) ? i.tags : []).map((t) => String(t).slice(0, 30)).slice(0, 10),
      createdAt: isoDate(i.createdAt),
    };
    const used = new Set(JSON.stringify(item.question).match(/[a-z0-9]{8,40}\.[a-z0-9]{3,4}/g) ?? []);
    return { item, media: new Map([...media].filter(([n]) => used.has(n))) };
  });
}
