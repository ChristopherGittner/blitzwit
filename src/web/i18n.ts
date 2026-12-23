import { createContext, useContext } from 'react';
import { isLang, pickLang, type Lang } from '../shared/langs';
import en, { type Dict, type Key } from './locales/en';

export type { Lang };

const KEY = 'bw.lang';

/** English is always there as the fallback. The others are loaded when they are needed, so phones don't fetch them all. */
const LOADERS: Record<Exclude<Lang, 'en'>, () => Promise<{ default: Dict }>> = {
  de: () => import('./locales/de'),
  es: () => import('./locales/es'),
  fr: () => import('./locales/fr'),
  it: () => import('./locales/it'),
  pt: () => import('./locales/pt'),
  nl: () => import('./locales/nl'),
  pl: () => import('./locales/pl'),
  tr: () => import('./locales/tr'),
};
const dicts: Partial<Record<Lang, Dict>> = { en };

/** Has to be done before makeT(lang). */
export async function loadLang(lang: Lang): Promise<void> {
  if (lang !== 'en') dicts[lang] ??= (await LOADERS[lang]()).default;
}

/** The language picked in the dialog, or null to follow the browser. */
export function savedLang(): Lang | null {
  const saved = localStorage.getItem(KEY);
  return isLang(saved) ? saved : null;
}

export function saveLang(lang: Lang | null) {
  if (lang) localStorage.setItem(KEY, lang);
  else localStorage.removeItem(KEY);
}

export const browserLang = (): Lang => pickLang(navigator.languages?.length ? navigator.languages : [navigator.language ?? '']);

/** True for known error keys; used to ignore made-up ?error= values in links. */
export const isErrorKey = (k: string | null): k is string => !!k && k.startsWith('error.') && k in en;

export type T = (key: Key | string, vars?: Record<string, string | number>) => string;

export function makeT(lang: Lang): T {
  return (key, vars) => {
    let s = (dicts[lang] as Record<string, string> | undefined)?.[key] ?? (en as Record<string, string>)[key] ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  };
}

export interface I18n {
  lang: Lang;
  /** What was picked in the dialog; null = follow the browser. */
  choice: Lang | null;
  setLang: (l: Lang | null) => void;
  t: T;
}

export const I18nContext = createContext<I18n>({ lang: 'en', choice: null, setLang: () => {}, t: makeT('en') });

export const useI18n = () => useContext(I18nContext);
