/** Interface languages. To add one, see "Adding a language" in the README. */
export const LANGUAGES = {
  // name: what speakers call it (shown in the language dialog); english: for prompts to AI models.
  en: { name: 'English', english: 'English' },
  de: { name: 'Deutsch', english: 'German' },
  es: { name: 'Español', english: 'Spanish' },
  fr: { name: 'Français', english: 'French' },
  it: { name: 'Italiano', english: 'Italian' },
  pt: { name: 'Português', english: 'Brazilian Portuguese' },
  nl: { name: 'Nederlands', english: 'Dutch' },
  pl: { name: 'Polski', english: 'Polish' },
  tr: { name: 'Türkçe', english: 'Turkish' },
} as const;

export type Lang = keyof typeof LANGUAGES;
export const LANGS = Object.keys(LANGUAGES) as Lang[];

export const isLang = (x: unknown): x is Lang => typeof x === 'string' && Object.hasOwn(LANGUAGES, x);

/** The first supported language in a browser's list, such as ["pt-PT", "en"]. */
export function pickLang(wanted: readonly string[]): Lang {
  for (const w of wanted) {
    const base = w.toLowerCase().split('-')[0];
    if (isLang(base)) return base;
  }
  return 'en';
}
