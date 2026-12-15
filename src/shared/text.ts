import { normalizeText } from './scoring.js';

/**
 * A small, deliberately conservative list of rude words (English + German).
 * Matching is on normalized whole words and common prefixes, so it catches the usual
 * suspects without censoring place names. Extend as needed.
 */
const BAD = [
  'fuck', 'fucking', 'fucker', 'shit', 'bitch', 'cunt', 'dick', 'cock', 'pussy', 'asshole', 'bastard',
  'slut', 'whore', 'nigger', 'nigga', 'faggot', 'retard', 'wanker', 'twat', 'porn', 'sex', 'nazi', 'hitler',
  'scheisse', 'scheiss', 'arsch', 'arschloch', 'fotze', 'hure', 'wichser', 'schlampe', 'ficken', 'fick',
  'missgeburt', 'spast', 'schwuchtel', 'neger', 'penis', 'vagina', 'titten', 'muschi', 'hurensohn', 'nutte',
];
const BAD_SET = new Set(BAD);
const BAD_PREFIX = ['fuck', 'shit', 'bitch', 'cunt', 'whore', 'slut', 'fick', 'scheis', 'arschl', 'hurens', 'wichs', 'nigg'];

export function isRude(word: string): boolean {
  const n = normalizeText(word).replace(/\s+/g, '');
  if (!n) return false;
  if (BAD_SET.has(n)) return true;
  // Leetspeak basics.
  const de = n.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');
  return BAD_SET.has(de) || BAD_PREFIX.some((p) => de.startsWith(p));
}

/** Replace rude words with asterisks, keeping everything else. */
export function maskRude(text: string): string {
  return text.replace(/[\p{L}\p{N}]+/gu, (w) => (isRude(w) ? '*'.repeat(w.length) : w));
}

export function containsRude(text: string): boolean {
  return (text.match(/[\p{L}\p{N}]+/gu) ?? []).some(isRude) || isRude(text.replace(/[^\p{L}\p{N}]/gu, ''));
}

/** Word cloud: group answers by normalized text (whole answers, max 3 words each, like the genre does). */
export function cloudWords(answers: string[]): { text: string; count: number }[] {
  const map = new Map<string, { text: string; count: number }>();
  for (const a of answers) {
    const display = a.trim().replace(/\s+/g, ' ');
    const key = normalizeText(display);
    if (!key) continue;
    const e = map.get(key) ?? { text: display, count: 0 };
    e.count++;
    map.set(key, e);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.text.localeCompare(b.text)).slice(0, 60);
}
