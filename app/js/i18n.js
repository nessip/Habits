// Język aplikacji. Teksty w kodzie są polskie, a en.js ma ich angielskie odpowiedniki.
// Użycie: tr('Zapisz') albo tr`od ${date}`. Język jest stały do przeładowania strony.
import en from './en.js';

const KEY = 'habits.lang', LANGS = ['pl', 'en'];
const stored = key => { try { return localStorage.getItem(key); } catch { return null; } };

function detect() {
  if (LANGS.includes(stored(KEY))) return stored(KEY);
  try { // dane zapisane przez wersję bez wyboru języka: aplikacja była po polsku
    const data = JSON.parse(stored('habits.data'));
    if (data?.rev) return data.prefs?.lang || 'pl';
  } catch { /* brak danych */ }
  return (navigator.languages?.[0] || navigator.language || '').toLowerCase().startsWith('pl') ? 'pl' : 'en';
}
export const LANG = detect();
export const LOCALE = LANG === 'pl' ? 'pl-PL' : 'en-US';
const dict = LANG === 'en' ? en : null;

export function tr(text, ...values) {
  if (typeof text === 'string') return dict?.[text] ?? text;
  if (!dict) return text.reduce((s, part, i) => s + values[i - 1] + part);
  const key = text.reduce((s, part, i) => `${s}{${i - 1}}${part}`);
  return (dict[key] ?? key).replace(/\{(\d)\}/g, (_, i) => values[i]);
}

/** Zapamiętuje język na urządzeniu, a gdy się zmienił, wczytuje stronę od nowa. Bez pamięci przeglądarki zostaje obecny, żeby nie zapętlić. */
export function setLang(lang) {
  if (!LANGS.includes(lang)) return;
  if (stored(KEY) !== lang) try { localStorage.setItem(KEY, lang); } catch { return; }
  if (lang !== LANG && stored(KEY) === lang) location.reload();
}

document.documentElement.lang = LANG;
if (LANG === 'en') document.querySelector('link[rel=manifest]')?.setAttribute('href', 'manifest.en.webmanifest');
