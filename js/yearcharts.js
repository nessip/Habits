// Year over year: yearly totals, race of the years and a map of months.
import * as L from './logic.js';
import { esc, num, bar, date, longDate, pickers, MONTHS, MONTHS_LONG } from './ui.js';
import { card, width } from './stats.js';
import { svg, text, line, dot, nearest, grid, f1 } from './runcharts.js';
import { axisFmt, dotted, range, round, show, small, stepOf } from './habitcharts.js';
import { tr } from './i18n.js';

function yearsOf(h, t) {
  const sums = new Map(), put = (n, v) => { if (v && n <= t) sums.set(n, (sums.get(n) || 0) + v); };
  if (h.type === 'bad') for (const e of h.events) put(e.day, e.amount);
  else for (const [n, e] of h.entries) put(n, h.type === 'check' ? +L.isDone(h, n) : e.value);
  const first = Math.min(L.yearOf(h.start), ...[...sums.keys()].map(L.yearOf)), last = L.yearOf(t);
  const start = Math.min(h.start, ...sums.keys());
  return range(first, last).map(y => {
    const a = Math.max(start, L.firstOfMonth(y, 0)), b = Math.min(t, L.firstOfMonth(y + 1, 0) - 1), months = Array(12).fill(0), cum = [];
    let total = 0;
    for (let n = a; n <= b; n++) { const v = sums.get(n) || 0; total += v; months[L.monthOf(n)] += v; cum.push(total); }
    const g = h.type === 'bad' ? null : L.goalInfo(h, b);
    return { y, a, b, total, months, cum, live: y === last, goal: g && a >= g.first ? g.target : 0 };
  });
}

const word = (h, v) => h.type === 'check' ? `${num(round(v), 1)}×` : show(h, round(v));

function yearList(h, all) {
  const peak = Math.max(...all.map(r => Math.max(r.total, r.goal))), bad = h.type === 'bad';
  const rows = all.map((r, i) => {
    const prev = all[i - 1], note = [], diff = prev ? r.total - prev.total : 0;
    if (prev?.total && (!r.live || diff >= 0)) note.push(tr`${diff < 0 ? '−' : '+'}${esc(word(h, Math.abs(diff)))} (${diff < 0 ? '−' : '+'}${num(Math.abs(diff / prev.total * 100), Math.abs(diff / prev.total) < .1 ? 1 : 0)}%) vs ${prev.y}`);
    else if (prev?.total && !bad) note.push(tr`${esc(word(h, -diff))} short of ${prev.y}`);
    if (r.live && prev && prev.cum.length && prev.a <= L.firstOfMonth(prev.y, 0) + (r.b - L.firstOfMonth(r.y, 0))) {
      const then = prev.cum[Math.min(prev.cum.length - 1, r.b - L.firstOfMonth(r.y, 0) - (prev.a - L.firstOfMonth(prev.y, 0)))];
      note.push(tr`a year earlier up to this day: ${esc(word(h, then))}`);
    }
    if (r.goal) note.push(tr`${num(Math.floor(r.total / r.goal * 100 + 1e-6))}% of the goal`);
    if (r.a > L.firstOfMonth(r.y, 0) && r.cum.length) note.push(tr`from ${date(r.a)}`);
    return `<li><div><small class="${r.live ? 'white' : ''}">${r.y}${r.live ? tr(', in progress') : ''}</small>${bar(peak ? r.total / peak : 0, r.goal ? r.goal / peak : 0)}<b>${esc(word(h, r.total))}</b>${note.length ? `<small>${note.join(' · ')}</small>` : ''}</div></li>`;
  });
  return `<ul class="links years">${rows.reverse().join('')}</ul>`;
}

/** Running total in every year that has any days. */
function race(h, days) {
  const W = width(true), H = small() ? 260 : 320, left = 52, right = 48, top = 14, bottom = 26, peak = Math.max(1, ...days.map(r => r.total)), step = stepOf(h, peak), roof = Math.ceil(peak / step - 1e-9) * step, fmt = axisFmt(h, roof);
  const x = k => left + (W - left - right) * Math.min(1, k / 366), y = v => top + (H - top - bottom) * (1 - v / roof), points = [], ends = [];
  let g = '', main = '';
  for (let v = 0; v <= roof + 1e-9; v += step) g += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, fmt(v), 'end');
  for (let m = 0; m < 12; m += small() ? 2 : 1) g += text(x((m + .5) * 30.5), H - 6, MONTHS[m]);
  for (const r of days) {
    const from = r.a - L.firstOfMonth(r.y, 0), d = `M${f1(x(from))} ${f1(y(0))}` + r.cum.map((v, i) => `L${f1(x(from + i + 1))} ${f1(y(v))}`).join('');
    r.cum.forEach((v, i) => points.push({ x: x(from + i + 1), y: y(v), tip: tr`${longDate(r.a + i)}
from the start of the year: ${word(h, v)}` }));
    if (r.live) main = `<path class="line" d="${d}"/><path class="nowdot" d="${dot(x(from + r.cum.length), y(r.total), 4.5)}"/>`; else g += `<path class="ghost" d="${d}"/>`;
    ends.push({ name: r.y, live: r.live, y: y(r.total) });
  }
  ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 14); });
  for (let i = ends.length - 1, lim = H - bottom; i >= 0; i--) { ends[i].y = Math.min(ends[i].y, lim); lim = ends[i].y - 14; }
  g += main + ends.map(e => text(W - right + 10, e.y + 4, e.name, 'start', e.live ? 'axis strong' : 'axis')).join('');
  pickers.set('years', nearest(points));
  return card(tr('Race of the years'), tr('Total from January 1 in each year'), svg('years', W, H, tr('Running total in each year'), g), 'wide');
}

function monthMap(h, days, t) {
  const short = v => h.type === 'time' ? (v >= 600 ? num(v / 60, 0) + ' h' : num(v, 0)) : v >= 10000 && small() ? num(v / 1000, 0) + 'k' : num(v, 0);
  const rows = [...days].reverse().map(r => ({ name: r.y, cells: r.months.map((v, m) => {
    const a = L.firstOfMonth(r.y, m), end = L.firstOfMonth(r.y, m + 1) - 1;
    return a > t || end < r.a ? null : { v, text: small() ? '' : short(v), tip: `${MONTHS_LONG[m]} ${r.y}\n${word(h, v)}` };
  }) }));
  return card(tr('Months and years'), tr('The same month in each year, one under another. The stronger the color, the more there was.'), grid(tr('Monthly totals in each year'), small() ? MONTHS.map(m => m[0]) : MONTHS, rows, h.color), 'wide');
}

/** ghost = the goal view already shows the previous year in the background, so the race makes sense only from three years on. */
export function yearCharts(h, t, ghost = false) {
  const all = yearsOf(h, t), full = all.filter(r => r.total);
  if (full.length < 2) return '';
  const done = full.filter(r => !r.live), top = full.reduce((a, r) => r.total > a.total ? r : a);
  const whole = v => v >= 100 ? Math.round(v) : v;
  const lead = tr`Most in ${top.y}: <b class="white">${esc(word(h, top.total))}</b>${done.length > 1 ? tr`, ${dotted(tr`${esc(word(h, whole(done.reduce((s, r) => s + r.total, 0) / done.length)))} a year`)} on average` : ''}`;
  return card(tr('Year over year'), dotted(lead), yearList(h, all.slice(all.indexOf(full[0]))), 'wide')
    + (full.length >= (ghost ? 3 : 2) ? race(h, full) : '') + monthMap(h, full, t);
}
