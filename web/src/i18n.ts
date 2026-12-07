import { useSyncExternalStore } from 'react';
import { BN } from './i18n-bn';

export type Lang = 'en' | 'bn';

const KEY = 'bc_lang';
const saved = localStorage.getItem(KEY);
let lang: Lang = saved === 'en' || saved === 'bn' ? saved : navigator.language.toLowerCase().startsWith('bn') ? 'bn' : 'en';
const listeners = new Set<() => void>();

const apply = () => { document.documentElement.lang = lang; };
apply();

export const getLang = () => lang;
export const locale = () => (lang === 'bn' ? 'bn-BD' : undefined);

export function setLang(next: Lang) {
  lang = next;
  localStorage.setItem(KEY, next);
  apply();
  listeners.forEach(f => f());
}

export function onLangChange(f: () => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** Re-renders the caller when the language changes. App calls it, so the whole tree follows. */
export const useLang = () => useSyncExternalStore(onLangChange, getLang);

/** Numbers in the reader's digits (০১২ in Bangla). */
export const num = (n: number) => n.toLocaleString(locale());

/**
 * The English text is the key: untranslated strings fall back to English instead of showing a key.
 * `{name}` placeholders are filled from `vars`; numbers are formatted for the current language.
 */
export function t(text: string, vars?: Record<string, string | number>) {
  let out = lang === 'bn' ? (BN[text] ?? text) : text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, typeof v === 'number' ? num(v) : v);
  return out;
}
