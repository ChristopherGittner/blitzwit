import type { Quiz } from './types.js';

/** Media files of quizzes that live on the presenter's computer: `/local/<name>` in the browser, `/live/<id>/<name>` during a game. */
export const LOCAL_PREFIX = '/local/';
export const MEDIA_NAME = /^[a-z0-9]{8,40}\.(png|jpg|gif|webp|mp3|ogg|wav|flac|m4a|webm)$/;
/** Largest single picture or sound file. */
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
const starts = (b: Uint8Array, bytes: number[]) => bytes.every((x, i) => b[i] === x);

/** Detects the image format from the file's first bytes. */
export function sniffImage(b: Uint8Array): string | undefined {
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts(b, [0xff, 0xd8, 0xff])) return 'jpg';
  if (ascii(b, 0, 6) === 'GIF87a' || ascii(b, 0, 6) === 'GIF89a') return 'gif';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'webp';
  return undefined;
}

/** Detects the audio container from the file's first bytes. */
export function sniffAudio(b: Uint8Array): string | undefined {
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) return 'mp3';
  if (ascii(b, 0, 4) === 'OggS') return 'ogg';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WAVE') return 'wav';
  if (ascii(b, 0, 4) === 'fLaC') return 'flac';
  if (ascii(b, 4, 8) === 'ftyp') return 'm4a';
  if (starts(b, [0x1a, 0x45, 0xdf, 0xa3])) return 'webm';
  return undefined;
}

export const sniffMedia = (b: Uint8Array) => sniffImage(b) ?? sniffAudio(b);

export const MEDIA_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  webm: 'audio/webm',
};
export const mimeOf = (name: string) => MEDIA_MIME[name.split('.').pop() ?? ''] ?? 'application/octet-stream';

/** A copy of the quiz with every picture and sound URL passed through `fn`. */
export function mapMedia(quiz: Quiz, fn: (url: string) => string | undefined): Quiz {
  const f = (u?: string) => (u ? fn(u) : u);
  return {
    ...quiz,
    cover: f(quiz.cover),
    questions: quiz.questions.map((q) => {
      const url = f(q.audio?.url);
      return {
        ...q,
        image: f(q.image),
        audio: q.audio && url ? { ...q.audio, url } : undefined,
        choices: q.choices.map((c) => ({ ...c, image: f(c.image) })),
      };
    }),
  };
}

export function mediaUrls(quiz: Quiz): string[] {
  const out = new Set<string>();
  mapMedia(quiz, (u) => {
    out.add(u);
    return u;
  });
  return [...out];
}

/** File names of the `/local/` media a quiz uses. */
export const localMediaNames = (quiz: Quiz) =>
  mediaUrls(quiz)
    .filter((u) => u.startsWith(LOCAL_PREFIX))
    .map((u) => u.slice(LOCAL_PREFIX.length));

/** Plain text of a quiz, kept with a content report because the quiz itself is not stored. */
export function quizAsText(quiz: Quiz, max = 20_000): string {
  const lines = [quiz.title, quiz.description];
  quiz.questions.forEach((q, i) => {
    const answers = [
      ...q.choices.map((c) => [c.text, c.match].filter(Boolean).join(' = ')),
      ...(['typeanswer', 'buzzer'].includes(q.type) ? q.accepted : []),
    ].filter(Boolean);
    lines.push(`${i + 1}. ${q.text}${answers.length ? ` [${answers.join(' | ')}]` : ''}`, q.body ?? '', q.video?.url ?? '', /^https?:/.test(q.image ?? '') ? q.image! : '');
  });
  return lines.filter(Boolean).join('\n').slice(0, max);
}
