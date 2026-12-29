// Visit counter: how many times the app has been opened, on all devices together.
import { state, push } from './store.js';
import * as L from './logic.js';
import { num, plural, date, longDate } from './ui.js';
import { today } from './app.js';
import { facet, round } from './habitcharts.js';
import { tr } from './i18n.js';

const SEEN = 'habits.seen', BREAK = 5 * 60000; // shorter breaks and reloads still belong to the same visit
let seen = 0, first = true;

/** back = the user has just returned to the app. Without it only the current visit is extended. */
export function look(back = false) {
  if (document.hidden || !state.loaded || state.need) return;
  const now = Date.now();
  try { seen = +localStorage.getItem(SEEN) || seen; } catch { /* memory still works */ }
  const old = Math.abs(now - seen) > BREAK;
  if (old && !back && !first) return;
  first = false;
  seen = now;
  try { localStorage.setItem(SEEN, now); } catch { /* memory still works */ }
  if (old) push({ t: 'visit', day: L.ds(today()) });
}

const times = n => `${num(n)} ${plural(n, 'time', 'times')}`;

export function visitsCard() {
  const t = today(), all = [...state.visits].filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0]);
  if (!all.length) return '';
  const start = all[0][0], total = all.reduce((s, [, n]) => s + n, 0), best = all.reduce((a, r) => r[1] >= a[1] ? r : a);
  const sum = from => all.reduce((s, [d, n]) => s + (d >= from ? n : 0), 0), full = Math.max(0, t - start); // average without the current day
  const now = state.visits.get(t) || 0, peak = best[1], from = t - 29, top = Math.max(1, ...all.filter(([d]) => d >= from).map(r => r[1]));
  const bars = Array.from({ length: 30 }, (_, i) => {
    const n = from + i, v = state.visits.get(n) || 0, h = v / top * 76;
    return `<rect class="mark" x="${i * 10 + 1}" y="${(80 - h).toFixed(1)}" width="8" height="${h.toFixed(1)}" rx="1.5"/><rect class="hit" x="${i * 10}" y="0" width="10" height="80" ${n < start ? '' : `data-tip="${longDate(n)}\n${times(v)}"`}/>`;
  }).join('');
  return `<section class="card visits"><h2>${tr('App visits')}</h2>
    <p><b class="big">${tr`${num(total)}</b> <span class="muted">${plural(total, 'time', 'times')} since ${date(start)}`}</span></p>
    <ul class="facets">${facet(tr('Today'), num(now))}${facet(tr('This month|in'), num(sum(L.firstOfMonth(L.yearOf(t), L.monthOf(t)))))}${facet(tr('Daily average|visits'), full ? num(round((total - now) / full), 1) : '–', full ? tr('without today') : tr('from tomorrow'))}${facet(tr('Best day|record'), num(peak), date(best[0]))}</ul>
    <svg class="chart" viewBox="0 0 300 80" role="img" aria-label="${tr('Visits in the last 30 days')}">${bars}</svg><p class="hint">${tr('The last 30 days, phone and computer together. Coming back within 5 minutes counts as the same visit.')}</p></section>`;
}
