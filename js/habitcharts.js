// Charts of regular habits, bad habits and counts: today against a usual day, clock, gaps, streaks, months, records and connections.
import { state } from './store.js';
import * as L from './logic.js';
import { esc, num, pct, plural, amount, chart, bar, date, longDate, duration, moment, time, pickers, DAYS, DAYS_LONG, PERIODS } from './ui.js';
import { card, width } from './stats.js';
import { f1, svg, text, line, dot, key, nearest, grid, stacked, edge, BAND_COLORS } from './runcharts.js';
import { tr } from './i18n.js';
import { GUEST } from './guest.js';

const MIN = 60000, DAYMIN = 1440;
export const days = n => `${num(n)} ${plural(n, 'day', 'days')}`;
export const small = () => width(true) < 600;
export const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
export const round = v => Math.round(v * 10) / 10;
export const show = (h, v) => h.type === 'time' ? amount(h, v) : h.unit ? `${num(v, 1)} ${h.unit}` : `${num(v, 1)}×`;
/** Ends a sentence with a full stop, unless it ends with an abbreviation, e.g. "pcs." */
export const dotted = s => /\.(<\/b>)?$/.test(s) ? s : s + '.';
/** Duration without seconds if it is at least a minute. */
const dur = ms => ms < MIN ? duration(ms) : duration(Math.round(ms / MIN) * MIN).replace(/ 0 s$/, '');
const middle = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
/** Amount axis: minutes from 5 hours up are shown as hours. */
export const axisFmt = (h, max) => h.type === 'time' && max >= 300 ? v => num(v / 60, 1) + ' h' : v => num(v);

const startHour = () => state.prefs.day_start || 0;
/** Minute of the day counted from the configured start of the day. */
export const minuteOf = ms => { const d = new Date(ms); return (d.getHours() * 60 + d.getMinutes() - startHour() * 60 + DAYMIN) % DAYMIN; };
export const clock = m => { const x = (Math.round(m) + startHour() * 60) % DAYMIN; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

/** Shared data of a habit: the total of each day and the timed entries. */
function facts(h, t) {
  const log = L.isLogged(h), first = log ? Math.min(h.start, h.events[0]?.day ?? h.start) : L.firstDay(h);
  const rows = log ? h.events.map(e => ({ day: e.day, at: e.at, amount: e.amount })) : L.dayLog(h, state.sessions, first, t);
  const timed = state.hours ? rows.filter(r => r.at != null).sort((a, b) => a.at - b.at) : [], sums = new Map(), byDay = new Map();
  if (log) for (const r of rows) sums.set(r.day, (sums.get(r.day) || 0) + r.amount);
  else for (const [n, e] of h.entries) if (n >= first && n <= t) sums.set(n, e.value);
  for (const r of timed) byDay.has(r.day) ? byDay.get(r.day).push(r) : byDay.set(r.day, [r]);
  const loose = new Set(rows.filter(r => r.at == null).map(r => r.day)); // days with an amount but no time
  // the first day may have started halfway through, so it is compared only when there are no other days
  const from = first + 1 < t ? first + 1 : first;
  return { h, t, log, gaps: h.type === 'bad', first, from, timed, byDay, loose, count: t - first + 1, value: n => sums.get(n) || 0, active: n => log || n < h.start || (!!L.planOn(h, n) && !L.entry(h, n).skipped) };
}
export const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

// ---------- day and hours ----------

/** Today's running total against the average of recent days. */
function todayCurve(f, wide) {
  const past = range(Math.max(f.from, f.t - 30), f.t - 1).filter(n => f.active(n) && !f.loose.has(n));
  if (!past.length || !f.timed.length || !past.some(n => f.byDay.has(n))) return '';
  const STEP = 10, slots = DAYMIN / STEP + 1;
  const curve = n => { const out = Array(slots).fill(0); for (const r of f.byDay.get(n) || []) { const a = minuteOf(r.at), len = (r.seconds || 0) / 60; for (let i = 0; i < slots; i++) out[i] += r.amount * (i === slots - 1 ? 1 : Math.max(0, Math.min(1, len ? (i * STEP - a) / len : i * STEP >= a ? 1 : 0))); } return out; };
  const curves = past.map(curve), avg = range(0, slots - 1).map(i => mean(curves.map(c => c[i])));
  const at = minuteOf(Date.now()), own = curve(f.t), now = f.loose.has(f.t) ? null : f.value(f.t);
  // exactly up to this minute, not interpolated between the points of the chart
  const upTo = r => { const a = minuteOf(r.at), len = (r.seconds || 0) / 60; return r.amount * (len ? Math.max(0, Math.min(1, (at - a) / len)) : +(at >= a)); };
  const usual = round(mean(past.map(n => (f.byDay.get(n) || []).reduce((sum, r) => sum + upTo(r), 0))));
  const W = width(wide), H = 230, left = 48, right = 14, top = 16, bottom = 26, quart = p => range(0, slots - 1).map(i => { const s = curves.map(c => c[i]).sort((a, b) => a - b); return s[Math.floor((s.length - 1) * p)]; }), lo = quart(.25), hi = quart(.75), peak = Math.max(1e-6, now || 0, ...avg, ...(curves.length >= 5 ? hi : []));
  const x = m => left + (W - left - right) * m / DAYMIN, step = stepOf(f.h, peak), roof = Math.ceil(peak / step) * step, y = v => top + (H - top - bottom) * (1 - v / roof), fmt = axisFmt(f.h, roof);
  let g = '';
  for (let v = 0; v <= roof + 1e-9; v += step) g += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, fmt(v), 'end');
  for (let m = 0; m <= DAYMIN; m += small() ? 360 : wide ? 120 : 240) g += text(x(m), H - 6, clock(m === DAYMIN ? m - 1 : m), m === DAYMIN ? 'end' : m ? 'middle' : 'start');
  if (curves.length >= 5) {
    g += `<path class="band" d="M${hi.map((v, i) => `${f1(x(i * STEP))} ${f1(y(v))}`).join('L')}L${lo.map((v, i) => `${f1(x(i * STEP))} ${f1(y(v))}`).reverse().join('L')}z"/>`;
  }
  g += `<path class="ref" d="M${avg.map((v, i) => `${f1(x(i * STEP))} ${f1(y(v))}`).join('L')}"/>`;
  if (now != null) {
    let d = `M${left} ${f1(y(0))}`, sum = 0;
    for (const r of f.byDay.get(f.t) || []) {
      const a = Math.min(at, minuteOf(r.at)), b = Math.min(at, a + (r.seconds || 0) / 60);
      d += `H${f1(x(a))}`; sum += r.amount; d += r.seconds ? `L${f1(x(Math.max(a, b)))} ${f1(y(sum))}` : `V${f1(y(sum))}`;
    }
    g += `<path class="line" d="${d}H${f1(Math.max(left, x(at)))}"/><path class="nowdot" d="${dot(x(at), y(now), 4.5)}"/>`;
  }
  pickers.set('today', px => {
    if (px < left || px > W - right) return null;
    const m = DAYMIN * (px - left) / (W - left - right), i = Math.min(slots - 1, Math.round(m / STEP)), mine = now != null && m <= at;
    return { x: px, y: y(mine ? own[i] : avg[i]), d: dot(px, y(mine ? own[i] : avg[i]), 5), tip: tr`by ${i === slots - 1 ? tr('the end of the day') : clock(i * STEP)}
${mine ? tr`today: ${show(f.h, round(own[i]))}
` : ''}usually: ${show(f.h, round(avg[i]))}` };
  });
  const diff = now == null ? 0 : now - usual, same = Math.abs(diff) < Math.max(.5, usual * .05);
  const lead = now == null ? tr('A usual day hour by hour.') : tr`Today by ${clock(at)}: <b class="white">${esc(show(f.h, round(now)))}</b>, ${past.length === 1 && past[0] === f.t - 1 ? tr('yesterday') : tr('usually')} by this time: ${dotted(`<b class="white">${esc(show(f.h, round(usual)))}</b>`)} ${same ? tr('Same as usual.') : tr`That's ${esc(show(f.h, round(Math.abs(diff))))} ${diff > 0 ? tr('more') : tr('less')}.`}`;
  return card(tr('Today against a usual day'), lead, svg('today', W, H, tr('Running total during the day'), g)
    + `<p class="keys">${now == null ? '' : key('k-own', tr('today'))}${key('k-dash', past.length === 1 ? (past[0] === f.t - 1 ? tr('yesterday') : date(past[0])) : tr`average of ${past.length} days`)}${curves.length >= 5 ? key('k-band', tr('half of the days fit here')) : ''}</p>`, wide ? 'wide' : '');
}
/** Step of the amount axis; long times use whole hours. */
export const stepOf = (h, peak) => h.type === 'time' && peak >= 300 ? nice(Math.max(1, peak / 240)) * 60 : nice(peak / 4);
/** Round axis step: 1, 2, 5, 10, 20, 50… */
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].find(m => m * p >= v - 1e-9) * p; };

/** Every day is a row, every entry a dot, and a timer session a line segment. */
function dayAxis(f) {
  if (f.timed.length < 3) return '';
  const max = small() ? 14 : 21, from = Math.max(f.first, f.t - max + 1), rows = range(from, f.t).reverse();
  if (!rows.some(n => f.byDay.has(n))) return '';
  const W = width(true), left = 82, right = 56, row = 24, top = 4, H = rows.length * row + 28, x = m => left + (W - left - right) * m / DAYMIN;
  const typical = [...f.timed].map(r => r.amount).sort((a, b) => a - b)[Math.floor(f.timed.length / 2)] || 1;
  let g = '';
  const ticks = small() ? 6 : 3;
  for (let k = 0; k <= 24; k += ticks) g += line(x(k * 60), top, x(k * 60), H - 24) + text(x(k * 60), H - 6, k === 24 ? '' : clock(k * 60));
  const points = [];
  let dots = '', bars = '';
  rows.forEach((n, i) => {
    const cy = top + i * row + row / 2, list = f.byDay.get(n) || [];
    g += text(left - 10, cy + 4, date(n), 'end', n === f.t ? 'axis strong' : 'axis') + `<rect class="lane" x="${left}" y="${f1(cy - 8)}" width="${f1(W - left - right)}" height="16" rx="8"/>`;
    g += text(W, cy + 4, f.value(n) ? num(f.value(n), 1) : '0', 'end', n === f.t ? 'axis strong' : 'axis');
    for (const r of list) {
      const a = minuteOf(r.at), len = (r.seconds || 0) / 60, w = Math.min(x(DAYMIN) - x(a), x(len) - left);
      const tip = `${moment(r.at)}\n${show(f.h, round(r.amount))}`;
      if (w > 7) { bars += `M${f1(x(a))} ${f1(cy - 5)}h${f1(w)}v10h${f1(-w)}z`; points.push({ x: x(a) + w / 2, y: cy, tip }); }
      else { dots += dot(x(a), cy, Math.max(3, Math.min(8, 4 * Math.sqrt(r.seconds ? 1 : r.amount / typical)))); points.push({ x: x(a), y: cy, tip }); }
    }
  });
  g += `<path class="beads" d="${dots}${bars}"/>`;
  const at = minuteOf(Date.now());
  g += line(x(at), top, x(at), top + row, 'now');
  pickers.set('axis', nearest(points));
  const full = range(Math.max(f.from, f.t - 30), f.t - 1).filter(n => f.byDay.has(n)), avgOf = pick => clock(middle(full.map(n => minuteOf(pick(f.byDay.get(n)).at)))), one = full.every(n => f.byDay.get(n).length === 1);
  return card(tr('Day timeline'), full.length > 1 ? one ? tr`Usually at <b class="white">${avgOf(l => l[0])}</b>. The day's total is on the right.` : tr`Usually the first entry is at <b class="white">${avgOf(l => l[0])}</b> and the last at <b class="white">${avgOf(l => l.at(-1))}</b>. The day's total is on the right.` : tr("Every dot is one entry, the day's total is on the right."),
    svg('axis', W, H, tr('Entries by day and hour'), g), 'wide');
}

function weekMap(f) {
  if (f.count < 8 || f.timed.length < 10) return '';
  const sums = DAYS.map(() => Array(24).fill(0)), n = DAYS.map((_, i) => range(f.first, f.t).filter(d => L.weekday(d) === i).length);
  for (const r of f.timed) sums[L.weekday(r.day)][new Date(r.at).getHours()] += r.amount;
  const hours = range(0, 23).map(i => (i + startHour()) % 24), hh = x => String(x % 24).padStart(2, '0') + ':00';
  let best = [0, 0], v = -1;
  const rows = DAYS.map((name, d) => ({ name, cells: hours.map(k => { const a = n[d] ? sums[d][k] / n[d] : 0; if (a > v) { v = a; best = [d, k]; } return { v: a, tip: tr`${DAYS_LONG[d]}, ${hh(k)}–${hh(k + 1)}
${show(f.h, round(a))} on average` }; }) }));
  return card(tr('Week at a glance'), tr`Average amount in every hour. Most: <b class="white">${DAYS_LONG[best[0]]}, ${hh(best[1])}–${hh(best[1] + 1)}</b>.`, grid(tr('Average amount by day of the week and hour'), hours.map(String), rows, f.h.color, { every: small() ? 3 : 1, cell: 26 }), 'wide');
}

// ---------- gaps (bad habits) ----------

function gapSpread(f, wide) {
  const s = f.timed.slice(1).map((r, i) => r.at - f.timed[i].at).filter(v => v > 0).sort((a, b) => a - b), n = s.length;
  if (n < 10) return '';
  let e = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440, 2880, 4320, 10080, 20160, 43200].map(m => m * MIN).filter(v => s.filter(l => l < v).length > n * .03 && v <= s[n - 1]);
  while (e.length > 9) e = e.filter((_, i) => i === 0 || i % 2 === 0);
  const b = [0, ...e], short = v => edge(v).replace(/ (dzień|dni|days?)/, 'd').replace(' min', 'm').replace(' h', 'h');
  const items = b.map((v, i) => { const c = s.filter(l => l >= v && l < (b[i + 1] ?? Infinity)).length; return { label: i ? short(v) + '+' : b[1] ? '<' + short(b[1]) : tr('all'), value: c, tip: `${i === 0 ? (b[1] ? tr`below ${edge(b[1])}` : tr('all')) : b[i + 1] ? tr`from ${edge(v)} to ${edge(b[i + 1])}` : tr`at least ${edge(v)}`}\n${num(c)} ${plural(c, 'gap', 'gaps')} (${num(c / n * 100, 1)}%)` }; });
  return card(tr('How long the gaps are'), `${tr`Half of the gaps are longer than <b class="white">${dur(s[Math.floor(n / 2)])}`}</b>`, chart(items, { width: width(wide), title: tr('Distribution of gaps between entries') }), wide ? 'wide' : '');
}

/** Average gap between entries of the same day, without nights. */
function gapTrend(f, wide) {
  const items = range(Math.max(f.first, f.t - 29), f.t).map(n => {
    const l = f.byDay.get(n) || [], v = l.length > 1 ? (l.at(-1).at - l[0].at) / (l.length - 1) / MIN : null;
    return { label: date(n), value: v, tip: `${longDate(n)}\n${v == null ? (f.value(n) ? tr('one entry') : tr('no entries')) : tr`every ${dur(v * MIN)} on average`}` };
  });
  const known = items.filter(i => i.value != null);
  if (known.length < 3) return '';
  const top = Math.max(...known.map(i => i.value));
  return card(tr('Time between entries'), tr('Average gap during the day, without nights. The higher, the better.'), chart(items, { type: 'line', width: width(wide), title: tr('Average gap on each day'), fmt: top >= 120 ? v => num(v / 60, 1) + ' h' : v => num(v) + ' min' }), wide ? 'wide' : '');
}

// ---------- longer period ----------

/** Days as dots and the 7-day average as a line. */
function rolling(f, a) {
  const from = Math.max(f.first, a, f.t - 364), end = f.t - 1;
  if (f.h.type === 'check' || end - f.first < 13) return '';
  const list = range(Math.min(from, end - 6), end), W = width(true), H = 240, left = 48, right = 14, top = 14, bottom = 26;
  const avg = n => { const d = range(Math.max(f.first, n - 6), n); return mean(d.map(f.value)); };
  const p = !f.log && L.planOn(f.h, f.t), goal = p && p.freq === 'daily' ? p.target : 0;
  const sorted = list.map(f.value).sort((x, y) => x - y), peak = Math.max(1, goal, ...list.map(avg), sorted[Math.floor(sorted.length * .98)]), step = stepOf(f.h, peak), roof = Math.ceil(peak / step) * step, fmt = axisFmt(f.h, roof);
  const x = n => left + (W - left - right) * (n - list[0]) / Math.max(1, list.length - 1), y = v => top + (H - top - bottom) * (1 - Math.min(v, roof) / roof);
  let g = '';
  for (let v = 0; v <= roof + 1e-9; v += step) g += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, fmt(v), 'end');
  const every = Math.ceil(list.length / Math.max(2, Math.floor((W - left) / 110)));
  list.forEach((n, i) => { if ((list.length - 1 - i) % every === 0) g += text(Math.max(left + 32, Math.min(W - 36, x(n))), H - 6, date(n)); });
  if (goal) g += line(left, y(goal), W - right, y(goal), 'ref');
  g += `<path class="stars" d="${list.map(n => `M${f1(x(n))} ${f1(y(f.value(n)))}h0`).join('')}"/><path class="steps strongline" d="M${list.map(n => `${f1(x(n))} ${f1(y(avg(n)))}`).join('L')}"/>`;
  pickers.set('roll', px => {
    if (px < left - 6) return null;
    const n = Math.max(list[0], Math.min(end, Math.round(list[0] + (px - left) / (W - left - right) * (list.length - 1))));
    return { x: x(n), y: y(avg(n)), d: dot(x(n), y(avg(n)), 5), tip: tr`${longDate(n)}
${show(f.h, round(f.value(n)))}
7-day average: ${show(f.h, round(avg(n)))}` };
  });
  const last = avg(end), before = avg(end - 7);
  return card('Trend', tr`Average of the last 7 full days: <b class="white">${esc(show(f.h, round(last)))}</b> a day, a week earlier: ${dotted(`<b class="white">${esc(show(f.h, round(before)))}</b>`)}`, svg('roll', W, H, tr('Daily values and the 7-day average'), g)
    + `<p class="keys">${key('k-dot', tr('day'))}${key('k-line', tr('7-day average'))}${goal ? key('k-dash', tr`goal ${esc(amount(f.h, goal))}`) : ''}</p>`, 'wide');
}

/** Running total: this month against the previous ones. */
function monthRace(f, wide) {
  const y0 = L.yearOf(f.t), m0 = L.monthOf(f.t), check = f.h.type === 'check', months = [];
  const val = n => check ? +L.isDone(f.h, n) : f.value(n);
  for (let i = 0; i < 6; i++) {
    const a = L.firstOfMonth(y0, m0 - i), b = Math.min(f.t, L.firstOfMonth(y0, m0 - i + 1) - 1);
    if (b < f.first) break;
    let s = 0;
    months.push({ a, name: date(a).slice(0, 7), whole: a >= f.first, pts: range(Math.max(a, f.first), b).map(n => ({ n, d: n - a + 1, s: s += val(n) })) });
  }
  if (months.length < 2 || !months.some(m => m.pts.at(-1).s)) return '';
  const W = width(wide), H = 250, left = 48, right = 62, top = 14, bottom = 26, peak = Math.max(1, ...months.map(m => m.pts.at(-1).s)), step = stepOf(f.h, peak), roof = Math.ceil(peak / step) * step, fmt = axisFmt(f.h, roof);
  const x = d => left + (W - left - right) * d / 31, y = v => top + (H - top - bottom) * (1 - v / roof), points = [], ends = [];
  let g = '', main = '';
  for (let v = 0; v <= roof + 1e-9; v += step) g += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, fmt(v), 'end');
  for (const d of [1, 5, 10, 15, 20, 25, 31]) g += text(x(d), H - 6, d);
  months.forEach((m, i) => {
    const p = m.pts, d = `M${f1(x(p[0].d - 1))} ${f1(y(0))}` + p.map(q => `L${f1(x(q.d))} ${f1(y(q.s))}`).join(''), e = p.at(-1);
    if (i) g += `<path class="ghost" d="${d}"/>`; else main = `<path class="line" d="${d}"/><path class="nowdot" d="${dot(x(e.d), y(e.s), 4.5)}"/>`;
    for (const q of p) points.push({ x: x(q.d), y: y(q.s), tip: tr`${date(q.n)}
from the start of the month: ${check ? days(q.s) : show(f.h, round(q.s))}` });
    ends.push({ name: m.name, now: !i, y: y(e.s) });
  });
  ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 14); });
  for (let i = ends.length - 1, lim = H - bottom; i >= 0; i--) { ends[i].y = Math.min(ends[i].y, lim); lim = ends[i].y - 14; }
  g += main + ends.map(e => text(W - right + 10, e.y + 4, e.name, 'start', e.now ? 'axis strong' : 'axis')).join('');
  pickers.set('months', nearest(points));
  const d0 = f.t - months[0].a, before = months[1].whole ? months[1].pts[Math.min(d0, months[1].pts.length - 1)].s : null, word = v => esc(check ? days(v) : show(f.h, round(v)));
  return card(tr('Race of the months'), tr`Total from the start of the month.${before == null ? '' : ` ${tr`Now <b class="white">${word(months[0].pts.at(-1).s)}</b>, a month earlier at this point ${dotted(`<b class="white">${word(before)}</b>`)}`}`}`, svg('months', W, H, tr('Running total in each month'), g), wide ? 'wide' : '');
}

/** 100% bars: weeks or, with a longer history, months. */
function shares(f, wide) {
  const { h, t } = f, last = f.log ? t - 1 : t, a = f.log ? f.from : f.first;
  let names, colors, slot;
  if (f.log) {
    const top = Math.max(...range(a, last).map(f.value));
    if (!(top > 0)) return '';
    const step = Math.max(top > 4 ? 1 : .5, nice(top / 4)), k = Math.min(4, Math.ceil(top / step)), whole = h.events.every(r => Number.isInteger(r.amount)) && step >= 1;
    names = ['0', ...range(1, k).map(i => i === k && k * step < top ? tr`over ${num((i - 1) * step)}` : step === 1 && whole ? num(i) : whole ? `${num((i - 1) * step + 1)}–${num(i * step)}` : tr`up to ${num(i * step)}`)];
    colors = [5, 3, 2, 1, 0].slice(0, k + 1).map(i => BAND_COLORS[i]);
    slot = n => Math.min(k, Math.ceil(f.value(n) / step - 1e-9));
  } else {
    names = h.type === 'check' ? [tr('not done|legend'), tr('done')] : [tr('no entry'), tr('part of the goal'), tr('goal'), tr('over 150% of the goal')];
    colors = (h.type === 'check' ? [0, 3] : [0, 2, 3, 5]).map(i => BAND_COLORS[i]);
    slot = n => { const v = L.entry(h, n).value, goal = L.planOn(h, n).target; return h.type === 'check' ? +L.isDone(h, n) : L.isDone(h, n) ? (v >= goal * 1.5 ? 3 : 2) : v > 0 ? 1 : 0; };
  }
  const list = range(a, last).filter(n => f.log || (L.isDue(h, n) && !L.entry(h, n).skipped && (n < t || L.isDone(h, n))));
  if (list.length < 7) return '';
  const weekly = last - a < 70, of = n => weekly ? L.monday(n) : L.firstOfMonth(L.yearOf(n), L.monthOf(n)), rows = new Map();
  for (const n of list) { const k = of(n), r = rows.get(k) || Array(names.length).fill(0); r[slot(n)]++; rows.set(k, r); }
  const out = [...rows].slice(-10).reverse().map(([k, counts]) => ({ name: weekly ? date(k) : date(k).slice(0, 7), long: weekly ? `${date(k)} – ${date(k + 6)}` : date(k).slice(0, 7), strong: k === of(t), counts }));
  // parts that never occurred would only clutter the legend
  const used = names.map((_, i) => i).filter(i => out.some(r => r.counts[i])), only = l => used.map(i => l[i]);
  return card(f.log ? tr('Lighter and heavier days') : tr('How the goal is going'), `${f.log ? tr`Share of days by amount${h.unit ? ` (${esc(h.unit)})` : ''}` : tr('Share of days by result')}, ${weekly ? tr('week by week') : tr('month by month')}`,
    stacked(out.map(r => ({ ...r, counts: only(r.counts) })), only(names), only(colors), tr('Share of days in each period'), { wide, left: weekly ? 82 : 62, total: tr('Days') }), wide ? 'wide' : '');
}

// ---------- streaks and records (regular habits) ----------

/** Streak length after each period: [{start, end, v, kind}]. */
function streakLine(h, t) {
  let cur = 0, kind = null;
  const out = [];
  for (const u of L.units(h, h.start, t, t)) {
    if (kind && u.kind !== kind) { cur = 0; out.length = 0; }
    kind = u.kind;
    if (!u.skipped) { if (u.done) cur++; else if (!u.pending) cur = 0; }
    out.push({ start: u.start, end: u.end, v: cur, kind, done: u.done, skipped: u.skipped, pending: u.pending });
  }
  return out;
}

function landscape(f, a, wide) {
  const all = streakLine(f.h, f.t), list = all.filter(u => u.end >= a);
  if (list.length < 3 || !list.some(u => u.v)) return '';
  const W = width(wide), H = 230, left = 40, right = 14, top = 28, bottom = 26, best = Math.max(...list.map(u => u.v)), step = Math.max(1, nice(best / 4)), roof = Math.ceil(best / step) * step;
  const x0 = list[0].start, x1 = list.at(-1).end + 1, x = n => left + (W - left - right) * (n - x0) / (x1 - x0), y = v => top + (H - top - bottom) * (1 - v / roof), unit = v => `${num(v)} ${plural(v, ...PERIODS[list[0].kind])}`;
  let g = '', d = `M${left} ${y(0)}`;
  for (let v = 0; v <= roof; v += step) g += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, num(v), 'end');
  // a streak grows diagonally and drops vertically when broken
  list.forEach((u, i) => { const p = i ? list[i - 1].v : u.v ? u.v - 1 : 0; d += u.v < p ? `V${y(0)}H${f1(x(u.end + 1))}` : (i ? '' : `V${f1(y(p))}`) + `L${f1(x(u.end + 1))} ${f1(y(u.v))}`; });
  g += `<path class="area" d="${d}V${y(0)}z"/><path class="line" d="${d}"/>`;
  const top1 = list.findLast(u => u.v === best), tx = x(top1.end + 1);
  g += text(Math.max(left + 40, Math.min(W - right - 40, tx)), y(best) - 10, unit(best), 'middle', 'reflabel') + `<path class="rings" d="${dot(tx, y(best), 4.5)}"/>`;
  g += text(left, H - 6, date(x0), 'start') + text(W - right, H - 6, date(f.t), 'end');
  pickers.set('streak', px => {
    if (px < left) return null;
    const n = x0 + (px - left) / (W - left - right) * (x1 - x0), u = list.find(u => n < u.end + 1);
    if (!u) return null;
    const cx = (x(u.start) + x(u.end + 1)) / 2;
    return { x: cx, y: y(u.v), d: dot(x(u.end + 1), y(u.v), 5), tip: tr`${u.start === u.end ? longDate(u.start) : `${date(u.start)} – ${date(u.end)}`}
${u.skipped ? tr('skipped, ') : u.pending ? tr('in progress, ') : u.done ? '' : tr('streak broken, ')}streak: ${unit(u.v)}` };
  });
  const broken = list.filter((u, i) => i && !u.v && list[i - 1].v).length;
  return card(tr('Streak landscape'), broken ? tr`Every mountain is a streak. In this period it broke <b class="white">${num(broken)} ${plural(broken, 'time', 'times')}</b>.` : tr('Every mountain is a streak. In this period it never broke.'), svg('streak', W, H, tr('Streak length over time'), g), wide ? 'wide' : '');
}

export const facet = (label, value, sub) => `<li><span>${label}</span><b>${value}</b><small>${sub || ''}</small></li>`;
function best(list, value, sign = 1) { return list.length ? list.reduce((m, n) => value(n) * sign > value(m) * sign ? n : m) : null; }

function records(f, wide) {
  const { h, t } = f, out = [], full = range(f.from, t - 1);
  if (f.log) {
    if (!full.length) return '';
    const min = best(full, f.value, -1), max = best(range(f.first, t), f.value), withFirst = full.filter(n => f.byDay.has(n)), late = best(withFirst, n => minuteOf(f.byDay.get(n)[0].at));
    if (full.length > 1) out.push(facet(tr('Lightest day'), esc(show(h, f.value(min))), longDate(min)));
    out.push(facet(tr('Heaviest day'), esc(show(h, f.value(max))), longDate(max)));
    const g = f.gaps && f.timed.slice(1).map((r, i) => [f.timed[i].at, r.at]).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    if (g) out.push(facet(tr('Longest gap'), dur(g[1] - g[0]), `${moment(g[0])} – ${moment(g[1])}`));
    if (withFirst.length > 2) out.push(facet(tr('Latest first entry'), time(f.byDay.get(late)[0].at), longDate(late)));
    // the most within 60 minutes
    let peak = 0, when = null;
    for (let i = 0, j = 0, s = 0; i < f.timed.length; i++) { s += f.timed[i].amount; while (f.timed[i].at - f.timed[j].at >= 60 * MIN) s -= f.timed[j++].amount; if (s > peak) { peak = s; when = f.timed[j].at; } }
    if (peak) out.push(facet(tr('Most in one hour'), esc(show(h, round(peak))), tr`from ${moment(when)}`));
  } else {
    const check = h.type === 'check', line = streakLine(h, t), top = best(line.map((_, i) => i), i => line[i].v), done = range(f.first, t).filter(n => check ? L.isDone(h, n) : f.value(n) > 0);
    if (!done.length) return '';
    if (top != null && line[top].v) out.push(facet(tr('Longest streak'), `${num(line[top].v)} ${plural(line[top].v, ...PERIODS[line[top].kind])}`, `${date(line.slice(0, top + 1).findLast((u, i, a) => u.v && (!i || !a[i - 1].v))?.start ?? line[top].start)} – ${date(Math.min(t, line[top].end))}`));
    const week = n => range(n, Math.min(t, n + 6)).reduce((s, d) => s + (check ? +L.isDone(h, d) : f.value(d)), 0), weeks = [...new Set(done.map(L.monday))], bw = best(weeks, week), word = v => esc(check ? days(v) : show(h, round(v)));
    if (!check) { const d = best(done, f.value); out.push(facet(tr('Best day'), word(f.value(d)), longDate(d))); }
    out.push(facet(tr('Best week'), word(week(bw)), `${date(bw)} – ${date(bw + 6)}`));
    const s = state.sessions.filter(x => x.h === h.id).sort((a, b) => b.seconds - a.seconds)[0];
    if (s) out.push(facet(tr('Longest session'), dur(s.seconds * 1000), moment(s.started)));
    const total = check ? done.length : range(f.first, t).reduce((a, n) => a + f.value(n), 0), unit = h.type === 'time' ? 60 : 1, steps = check ? [7, 14, 30, 50, 100, 150, 200, 300, 365, 500, 750, 1000, 1500, 2000, 3000] : range(0, 9).flatMap(e => [1, 2.5, 5].map(m => m * 10 ** e));
    const next = steps.map(v => v * unit).find(v => v > total + L.EPS), span = Math.min(30, t - f.first + 1), pace = range(t - span + 1, t).reduce((a, n) => a + (check ? +L.isDone(h, n) : f.value(n)), 0) / span;
    if (next && total && !L.isGoal(h)) out.push(`<li class="goalrow"><span>${tr`Next milestone: ${word(next)}</span>${bar(total / next)}<small>${GUEST ? tr('so far: ') : tr('you have ')}${word(total)}${pace > 0 && (next - total) / pace < 3650 ? tr`, at the current pace around ${date(t + Math.max(1, Math.ceil((next - total) / pace)))}` : ''}`}</small></li>`);
  }
  return card(tr('Records'), '', `<ul class="facets">${out.join('')}</ul>`, wide ? 'wide' : '');
}

// ---------- connections ----------

const NEED = 14, SIDE = 5;
/** Pairs "on days with A versus without A" whose difference is too large to be chance (Welch's test). one = only the influence on this habit. */
function links(habits, t, one = null) {
  const list = habits.filter(h => h.type !== 'run' && !(h.archived) && !L.isGoal(h)).map(h => facts(h, t)), out = [];
  const did = f => n => f.log ? f.value(n) > 0 : L.isDone(f.h, n), known = (f, n) => n >= f.from && (f.log || (L.planOn(f.h, n) && !L.entry(f.h, n).skipped && (L.isDue(f.h, n) || L.planOn(f.h, n).freq !== 'days')));
  for (const b of list) {
    if (one && b.h !== one) continue;
    for (const a of list) {
      if (a === b) continue;
      const yes = [], no = [];
      for (let n = Math.max(a.from, b.from, t - 180); n < t; n++) if (known(a, n) && known(b, n)) (did(a)(n) ? yes : no).push(b.log ? b.value(n) : +L.isDone(b.h, n));
      if (yes.length < SIDE || no.length < SIDE || yes.length + no.length < NEED) continue;
      const m1 = mean(yes), m0 = mean(no), v = (l, m) => l.reduce((s, x) => s + (x - m) ** 2, 0) / (l.length - 1), se = Math.sqrt(v(yes, m1) / yes.length + v(no, m0) / no.length), z = se ? Math.abs(m1 - m0) / se : m1 === m0 ? 0 : 9;
      if (z >= 3.2) out.push({ a, b, m1, m0, z, yes: yes.length, no: no.length });
    }
  }
  // of the pair A→B and B→A only the clearer one stays
  const seen = new Set();
  return out.sort((x, y) => y.z - x.z).filter(l => { const k = [l.a.h.id, l.b.h.id].sort().join(); return !seen.has(k) && seen.add(k); }).slice(0, 4);
}

export function linkCard(habits, t, one = null) {
  const found = links(habits, t, one);
  if (!found.length) return '';
  const val = (l, v) => l.b.log ? esc(show(l.b.h, round(v))) : pct(v);
  return card(tr('Connections'), tr('Differences that are hard to call a coincidence. They show what goes together, not what causes what.'), `<ul class="links">${found.map(l => {
    const top = Math.max(l.m1, l.m0), name = `${esc(l.a.h.icon)} ${esc(l.a.h.name)}`;
    const row = (label, v, n) => `<div><small>${label} (${days(n)})</small>${bar(top ? v / top : 0)}<b>${val(l, v)}</b></div>`;
    return `<li style="--hc:${l.b.h.color}"><p><b class="white">${esc(l.b.h.icon)} ${esc(l.b.h.name)}</b> ${l.b.log ? tr('per day') : tr('done|rate')}</p>${row(tr`days with: ${name}`, l.m1, l.yes)}${row(tr`days without: ${name}`, l.m0, l.no)}</li>`;
  }).join('')}</ul>`, 'wide');
}

/** Recent days of all habits, one below another. */
export function mosaic(habits, t) {
  const n = small() ? 14 : 30, list = habits.filter(h => h.type !== 'run' && !h.archived), cols = range(t - n + 1, t);
  if (list.length < 2) return '';
  const cell = (f, d) => {
    if (d < f.first || (!f.log && !L.planOn(f.h, d))) return '<i class="none"></i>';
    const e = f.log ? null : L.entry(f.h, d), v = f.value(d), p = f.log ? v / f.top : L.isGoal(f.h) ? v / L.dayShare(f.h, d) : L.progress(f.h, d), off = e?.skipped || (!f.log && !v && !L.isDue(f.h, d));
    return `<i class="${off ? 'none' : `l${p <= 0 ? 0 : p >= 1 ? 4 : p >= .67 ? 3 : p >= .34 ? 2 : 1}`}" data-tip="${esc(`${f.h.name}\n${longDate(d)}\n${e?.skipped ? tr('skipped') : f.h.type === 'check' ? (v ? tr('done') : off ? tr('day off') : tr('not done')) : show(f.h, round(v))}`)}"></i>`;
  };
  return card(tr('Mosaic'), tr`The last ${days(n)}, habit by habit. The stronger the color, the closer to the goal, and for bad habits and counting: the more there was.` + (list.some(L.isGoal) ? ' ' + tr('For a yearly goal, the full color is its share for one day.') : ''), `<div class="mosaic" style="--n:${n}">${list.map(h => {
    const f = facts(h, t); f.top = Math.max(1e-9, ...cols.map(f.value));
    return `<a href="#statistics/${h.id}"><span class="emoji">${esc(h.icon)}</span><span class="name">${esc(h.name)}</span></a><div style="--hc:${h.color}">${cols.map(d => cell(f, d)).join('')}</div>`;
  }).join('')}</div><p class="keys spread"><span>${date(cols[0])}</span><span>${date(t)}</span></p>`, 'wide');
}

// ---------- layout ----------

/** Half-width cards; an odd last one takes the whole row. */
export function pack(makers) {
  const ready = makers.filter(m => m(false));
  return ready.map((m, i) => m(i === ready.length - 1 && ready.length % 2 === 1)).join('');
}

/** What is still missing and when it will appear. */
function upcoming(f, others) {
  if (GUEST) return '';
  const list = [], add = (name, day) => { if (day > f.t) list.push([name, day]); };
  if (f.timed.length) add(tr('Week at a glance'), f.first + 7);
  const goal = !f.log && L.isGoal(f.h);
  if (f.log) add(tr('Lighter and heavier days'), f.first + 8);
  else if (L.planOn(f.h, f.t)?.freq === 'daily') add(tr('How the goal is going'), f.first + 7);
  if (f.h.type !== 'check') add('Trend', f.first + 14);
  if (L.firstOfMonth(L.yearOf(f.t), L.monthOf(f.t)) <= f.first) add(tr('Race of the months'), L.firstOfMonth(L.yearOf(f.t), L.monthOf(f.t) + 1));
  if (others && !goal) add(tr('Connections with other habits, if there are any'), f.first + NEED + 1);
  if (!list.length) return '';
  return card(tr('Coming soon'), tr('These charts need a bit more history'), `<ul class="soon">${list.sort((a, b) => a[1] - b[1]).map(([n, d]) => `<li><span>${n}</span><b>${date(d)}</b></li>`).join('')}</ul>`, 'wide');
}

/** Set for a single habit; a = start of the chosen range, own = cards the view already had. */
export function habitCharts(h, t, a, own = []) {
  const f = facts(h, t), goal = !f.log && L.isGoal(h), timed = !f.log && h.type === 'check' ? null : f;
  return {
    top: pack([...own, w => timed ? todayCurve(f, w) : '', w => f.log ? '' : landscape(f, a, w), w => records(f, w)]) + (timed ? dayAxis(f) + weekMap(f) : ''),
    more: pack([w => f.gaps ? gapSpread(f, w) : '', w => f.gaps ? gapTrend(f, w) : '', w => goal ? '' : shares(f, w), w => monthRace(f, w)]) + rolling(f, a) + linkCard(state.habits, t, h) + upcoming(f, state.habits.some(x => x !== h && x.type !== 'run' && !x.archived)),
  };
}
