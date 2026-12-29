// Language of the app. The code is written in English, and pl.js holds the Polish texts.
// Usage: tr('Save') or tr`from ${date}`. The language is fixed until the page is reloaded.
// Where Polish needs different words for the same English text, a note after | tells them apart: tr('Archive|verb').
import pl, { FORMS } from './pl.js';

const KEY = 'habits.lang', LANGS = ['pl', 'en'];
const stored = key => { try { return localStorage.getItem(key); } catch { return null; } };

function detect() {
  if (LANGS.includes(stored(KEY))) return stored(KEY);
  try { // data saved by a version without a language choice: the app was in Polish then
    const data = JSON.parse(stored('habits.data'));
    if (data?.rev) return data.prefs?.lang || 'pl';
  } catch { /* no data */ }
  return (navigator.languages?.[0] || navigator.language || '').toLowerCase().startsWith('pl') ? 'pl' : 'en';
}
export const LANG = detect();
export const LOCALE = LANG === 'pl' ? 'pl-PL' : 'en-US';
const text = key => (LANG === 'pl' && pl[key]) || key.split('|')[0];

export function tr(key, ...values) {
  if (typeof key === 'string') return text(key);
  return text(key.reduce((s, part, i) => `${s}{${i - 1}}${part}`)).replace(/\{(\d)\}/g, (_, i) => values[i]);
}

/** Word forms for plural(): one, 2–4, five or more. English uses only the first and the last. */
export const forms = (one, many) => (LANG === 'pl' && FORMS[`${one}/${many}`]) || [text(one), text(many), text(many)];

/** Remembers the language on this device and reloads the page if it has changed. Without browser storage the current one stays, to avoid a loop. */
export function setLang(lang) {
  if (!LANGS.includes(lang)) return;
  if (stored(KEY) !== lang) try { localStorage.setItem(KEY, lang); } catch { return; }
  if (lang !== LANG && stored(KEY) === lang) location.reload();
}

document.documentElement.lang = LANG;
if (LANG === 'pl') document.querySelector('link[rel=manifest]')?.setAttribute('href', 'manifest.pl.webmanifest');
