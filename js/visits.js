// Visit counter: how many times the app has been opened, on all devices together.
import { state, push } from './store.js';
import * as L from './logic.js';
import { num, plural, date, longDate, DAYS, DAYS_LONG, esc } from './ui.js';
import { today } from './app.js';
import { facet, round } from './habitcharts.js';
import { dayGrid, level } from './stats.js';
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
  if (old) push({ t: 'visit', day: L.ds(today()), hour: new Date().getHours() });
}

const times = n => `${num(n)} ${plural(n, 'time', 'times')}`;

/** Darkness of a square: full from a strong value (three quarters are lower), so that one record doesn't fade the rest. */
function shades(values) {
  const v = values.filter(Boolean).sort((a, b) => a - b), strong = Math.max(3, v[Math.floor(v.length * .75)] || 0);
  return x => level(x / strong);
}
const LEGEND = () => `<div class="legend"><span>${tr('Less <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> More')}</span></div>`;

function yearMap(all, start, t) {
  const shade = shades(all.map(r => r[1]));
  return `<h3>${tr('Day by day')}</h3>${dayGrid(t, 53, n => n < start ? { level: -1, tip: tr('not counted yet') } : { level: shade(state.visits.get(n) || 0), tip: times(state.visits.get(n) || 0) })}${LEGEND()}`;
}

/** Day of the week and hour. The hours start where the day does, so a visit after midnight stays next to its evening. */
function hourMap() {
  const list = state.visitHours, sum = Array.from({ length: 7 }, () => Array(24).fill(0)), from = state.prefs.day_start;
  if (!list.length) return `<h3>${tr('When you look')}</h3><p class="muted">${tr('Hours are saved from this version on. The map starts with your next visit.')}</p>`;
  for (const { day, hour, count } of list) sum[L.weekday(day)][hour] += count;
  const flat = sum.flat(), shade = shades(flat), total = flat.reduce((a, b) => a + b, 0), peak = flat.indexOf(Math.max(...flat));
  const span = h => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;
  let cells = '';
  for (let k = 0; k < 24; k++) {
    const h = (from + k) % 24;
    if (k % 3 === 0) cells += `<span style="grid-column:${k + 2}">${String(h).padStart(2, '0')}</span>`;
    for (let d = 0; d < 7; d++) cells += `<i class="l${shade(sum[d][h])}" style="grid-area:${d + 2}/${k + 2}" data-tip="${esc(`${DAYS_LONG[d]}, ${span(h)}\n${times(sum[d][h])}`)}"></i>`;
  }
  const most = total >= 20 ? tr`Most often: ${DAYS_LONG[Math.floor(peak / 24)]}, ${span(peak % 24)}` : '';
  return `<h3>${tr('When you look')}</h3><div class="heatgrid hours" style="--w:24" role="img" aria-label="${esc(most || tr('Visits by day of the week and hour'))}">${DAYS.map((d, i) => `<span class="d" style="grid-area:${i + 2}/1">${d}</span>`).join('')}${cells}</div>${LEGEND()}
    <p class="hint">${most && most + '. '}${tr`Hours are counted since ${date(Math.min(...list.map(r => r.day)))}.`}</p>`;
}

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
  return `<section class="card wide heat visits"><h2>${tr('App visits')}</h2>
    <p><b class="big">${tr`${num(total)}</b> <span class="muted">${plural(total, 'time', 'times')} since ${date(start)}`}</span></p>
    <ul class="facets">${facet(tr('Today'), num(now))}${facet(tr('This month|in'), num(sum(L.firstOfMonth(L.yearOf(t), L.monthOf(t)))))}${facet(tr('Daily average|visits'), full ? num(round((total - now) / full), 1) : '–', full ? tr('without today') : tr('from tomorrow'))}${facet(tr('Best day|record'), num(peak), date(best[0]))}</ul>
    ${yearMap(all, start, t)}
    <div class="pair"><div><h3>${tr('Last 30 days')}</h3><svg class="chart" viewBox="0 0 300 80" role="img" aria-label="${tr('Visits in the last 30 days')}">${bars}</svg><p class="hint">${tr('Phone and computer together. Coming back within 5 minutes counts as the same visit.')}</p></div><div>${hourMap()}</div></div></section>`;
}
