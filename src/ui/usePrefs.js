// User preferences (language, theme) stored in localStorage, shared via a tiny store.
import { useSyncExternalStore } from 'react';
import { LANGUAGES, TRANSLATIONS } from '../i18n/translations.js';

const KEY = 'sp_prefs';
const defaultPrefs = { lang: 'en', theme: 'system' };

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...defaultPrefs, ...raw };
  } catch {
    return { ...defaultPrefs };
  }
}

let prefs = typeof localStorage !== 'undefined' ? read() : { ...defaultPrefs };
const listeners = new Set();

function emit() {
  for (const fn of listeners) fn(prefs);
}

export function setPrefs(patch) {
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
  applyTheme(prefs.theme);
  emit();
}

export function applyTheme(theme) {
  if (typeof document === 'undefined') return;
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const dark = theme === 'dark' || (theme !== 'light' && prefersDark);
  document.documentElement.classList.toggle('dark', dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#09090b' : '#155035');
}

export function isDark(theme = prefs.theme) {
  if (typeof window === 'undefined') return false;
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return theme === 'dark' || (theme !== 'light' && prefersDark);
}

export function usePrefs() {
  const value = useSyncExternalStore(
    (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    () => prefs,
    () => prefs,
  );
  return value;
}

/** Translate a key for the current language, falling back to English. */
export function translate(lang, key, vars) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
  let text = dict[key] ?? TRANSLATIONS.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  }
  return text;
}

export function useT() {
  const p = usePrefs();
  const lang = LANGUAGES.some((l) => l.code === p.lang) ? p.lang : 'en';
  const t = (key, vars) => translate(lang, key, vars);
  return { t, lang, prefs: p };
}
