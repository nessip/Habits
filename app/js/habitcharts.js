// Wykresy zwykłych i złych nawyków: dzień na tle zwykłego, oś doby, przerwy, serie, miesiące, rekordy i powiązania.
import { state } from './store.js';
import * as L from './logic.js';
import { esc, num, pct, plural, amount, chart, bar, date, longDate, duration, moment, time, pickers, DAYS, DAYS_LONG } from './ui.js';
import { card, width } from './stats.js';
import { f1, svg, text, line, dot, key, nearest, grid, stacked, edge, BAND_COLORS } from './runcharts.js';
import { tr } from './i18n.js';

const MIN = 60000, DAYMIN = 1440;
export const days = n => `${num(n)} ${plural(n, 'dzień', 'dni', 'dni')}`;
export const small = () => width(true) < 600;
export const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
export const round = v => Math.round(v * 10) / 10;
export const show = (h, v) => h.type === 'time' ? amount(h, v) : h.unit ? `${num(v, 1)} ${h.unit}` : `${num(v, 1)}×`;
/** Kończy zdanie kropką, ale nie po skrócie, np. „szt.”. */
export const dotted = s => /\.(<\/b>)?$/.test(s) ? s : s + '.';
/** Czas bez sekund, gdy trwa choć minutę. */
const dur = ms => ms < MIN ? duration(ms) : duration(Math.round(ms / MIN) * MIN).replace(/ 0 s$/, '');
const middle = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
/** Oś ilości: minuty od 5 godzin w górę jako godziny. */
export const axisFmt = (h, max) => h.type === 'time' && max >= 300 ? v => num(v / 60, 1) + ' h' : v => num(v);

const startHour = () => state.prefs.day_start || 0;
/** Minuta doby liczona od ustawionego początku dnia. */
const minuteOf = ms => { const d = new Date(ms); return (d.getHours() * 60 + d.getMinutes() - startHour() * 60 + DAYMIN) % DAYMIN; };
const clock = m => { const x = (Math.round(m) + startHour() * 60) % DAYMIN; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

/** Wspólne dane nawyku: suma każdego dnia i wpisy z godziną. */
function facts(h, t) {
  const bad = h.type === 'bad', first = bad ? Math.min(h.start, h.events[0]?.day ?? h.start) : L.firstDay(h);
  const rows = bad ? h.events.map(e => ({ day: e.day, at: e.at, amount: e.amount })) : L.dayLog(h, state.sessions, first, t);
  const timed = rows.filter(r => r.at != null).sort((a, b) => a.at - b.at), sums = new Map(), byDay = new Map();
  if (bad) for (const r of rows) sums.set(r.day, (sums.get(r.day) || 0) + r.amount);
  else for (const [n, e] of h.entries) if (n >= first && n <= t) sums.set(n, e.value);
  for (const r of timed) byDay.has(r.day) ? byDay.get(r.day).push(r) : byDay.set(r.day, [r]);
  const loose = new Set(rows.filter(r => r.at == null).map(r => r.day)); // dni z ilością bez godziny
  // pierwszy dzień bywa zaczęty w połowie, więc do porównań wchodzi tylko wtedy, gdy nie ma innych
  const from = first + 1 < t ? first + 1 : first;
  return { h, t, bad, first, from, timed, byDay, loose, count: t - first + 1, value: n => sums.get(n) || 0, active: n => bad || n < h.start || (!!L.planOn(h, n) && !L.entry(h, n).skipped) };
}
export const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

// ---------- dzień i godziny ----------

/** Dzisiejsza suma narastająco na tle średniej z ostatnich dni. */
function todayCurve(f, wide) {
  const past = range(Math.max(f.from, f.t - 30), f.t - 1).filter(n => f.active(n) && !f.loose.has(n));
  if (!past.length || !f.timed.length || !past.some(n => f.byDay.has(n))) return '';
  const STEP = 10, slots = DAYMIN / STEP + 1;
  const curve = n => { const out = Array(slots).fill(0); for (const r of f.byDay.get(n) || []) { const a = minuteOf(r.at), len = (r.seconds || 0) / 60; for (let i = 0; i < slots; i++) out[i] += r.amount * (i === slots - 1 ? 1 : Math.max(0, Math.min(1, len ? (i * STEP - a) / len : i * STEP >= a ? 1 : 0))); } return out; };
  const curves = past.map(curve), avg = range(0, slots - 1).map(i => mean(curves.map(c => c[i])));
  const at = minuteOf(Date.now()), own = curve(f.t), now = f.loose.has(f.t) ? null : f.value(f.t);
  // dokładnie do tej minuty, a nie z przybliżenia między punktami wykresu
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
    return { x: px, y: y(mine ? own[i] : avg[i]), d: dot(px, y(mine ? own[i] : avg[i]), 5), tip: tr`do ${i === slots - 1 ? tr('końca dnia') : clock(i * STEP)}\n${mine ? tr`dziś: ${show(f.h, round(own[i]))}\n` : ''}zwykle: ${show(f.h, round(avg[i]))}` };
  });
  const diff = now == null ? 0 : now - usual, same = Math.abs(diff) < Math.max(.5, usual * .05);
  const lead = now == null ? tr('Zwykły dzień godzina po godzinie.') : tr`Dziś do ${clock(at)}: <b class="white">${esc(show(f.h, round(now)))}</b>, ${past.length === 1 && past[0] === f.t - 1 ? tr('wczoraj') : tr('zwykle')} o tej porze: ${dotted(`<b class="white">${esc(show(f.h, round(usual)))}</b>`)} ${same ? tr('Idzie tak samo jak zwykle.') : tr`To ${esc(show(f.h, round(Math.abs(diff))))} ${diff > 0 ? tr('więcej') : tr('mniej')}.`}`;
  return card(tr('Dziś na tle zwykłego dnia'), lead, svg('today', W, H, tr('Suma narastająco w ciągu dnia'), g)
    + `<p class="keys">${now == null ? '' : key('k-own', tr('dziś'))}${key('k-dash', past.length === 1 ? (past[0] === f.t - 1 ? tr('wczoraj') : date(past[0])) : tr`średnia z ${past.length} dni`)}${curves.length >= 5 ? key('k-band', tr('połowa dni mieści się tutaj')) : ''}</p>`, wide ? 'wide' : '');
}
/** Krok osi ilości; długie czasy mają pełne godziny. */
export const stepOf = (h, peak) => h.type === 'time' && peak >= 300 ? nice(Math.max(1, peak / 240)) * 60 : nice(peak / 4);
/** Okrągły krok osi: 1, 2, 5, 10, 20, 50… */
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 5, 10].find(m => m * p >= v - 1e-9) * p; };

/** Każdy dzień to wiersz, każdy wpis to kropka, a sesja z timerem to odcinek. */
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
  return card(tr('Oś doby'), full.length > 1 ? one ? tr`Zwykle o <b class="white">${avgOf(l => l[0])}</b>. Po prawej suma dnia.` : tr`Zwykle pierwszy wpis o <b class="white">${avgOf(l => l[0])}</b>, ostatni o <b class="white">${avgOf(l => l.at(-1))}</b>. Po prawej suma dnia.` : tr('Każda kropka to jeden wpis, po prawej suma dnia.'),
    svg('axis', W, H, tr('Wpisy według dnia i godziny'), g), 'wide');
}

function weekMap(f) {
  if (f.count < 8 || f.timed.length < 10) return '';
  const sums = DAYS.map(() => Array(24).fill(0)), n = DAYS.map((_, i) => range(f.first, f.t).filter(d => L.weekday(d) === i).length);
  for (const r of f.timed) sums[L.weekday(r.day)][new Date(r.at).getHours()] += r.amount;
  const hours = range(0, 23).map(i => (i + startHour()) % 24), hh = x => String(x % 24).padStart(2, '0') + ':00';
  let best = [0, 0], v = -1;
  const rows = DAYS.map((name, d) => ({ name, cells: hours.map(k => { const a = n[d] ? sums[d][k] / n[d] : 0; if (a > v) { v = a; best = [d, k]; } return { v: a, tip: tr`${DAYS_LONG[d]}, ${hh(k)}–${hh(k + 1)}\nśrednio ${show(f.h, round(a))}` }; }) }));
  return card(tr('Tydzień w pigułce'), tr`Średnia ilość w każdej godzinie. Najwięcej: <b class="white">${DAYS_LONG[best[0]]}, ${hh(best[1])}–${hh(best[1] + 1)}</b>.`, grid(tr('Średnia ilość według dnia tygodnia i godziny'), hours.map(String), rows, f.h.color, { every: small() ? 3 : 1, cell: 26 }), 'wide');
}

// ---------- przerwy (złe nawyki) ----------

function gapSpread(f, wide) {
  const s = f.timed.slice(1).map((r, i) => r.at - f.timed[i].at).filter(v => v > 0).sort((a, b) => a - b), n = s.length;
  if (n < 10) return '';
  let e = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 720, 1440, 2880, 4320, 10080, 20160, 43200].map(m => m * MIN).filter(v => s.filter(l => l < v).length > n * .03 && v <= s[n - 1]);
  while (e.length > 9) e = e.filter((_, i) => i === 0 || i % 2 === 0);
  const b = [0, ...e], short = v => edge(v).replace(/ (dzień|dni)/, 'd').replace(' min', 'm').replace(' h', 'h');
  const items = b.map((v, i) => { const c = s.filter(l => l >= v && l < (b[i + 1] ?? Infinity)).length; return { label: i ? short(v) + '+' : b[1] ? '<' + short(b[1]) : tr('wszystkie'), value: c, tip: `${i === 0 ? (b[1] ? tr`poniżej ${edge(b[1])}` : tr('wszystkie')) : b[i + 1] ? tr`od ${edge(v)} do ${edge(b[i + 1])}` : tr`co najmniej ${edge(v)}`}\n${num(c)} ${plural(c, 'przerwa', 'przerwy', 'przerw')} (${num(c / n * 100, 1)}%)` }; });
  return card(tr('Jak długie są przerwy'), `${tr`Połowa przerw trwa dłużej niż <b class="white">${dur(s[Math.floor(n / 2)])}`}</b>`, chart(items, { width: width(wide), title: tr('Rozkład przerw między wpisami') }), wide ? 'wide' : '');
}

/** Średni odstęp między wpisami tego samego dnia, bez nocy. */
function gapTrend(f, wide) {
  const items = range(Math.max(f.first, f.t - 29), f.t).map(n => {
    const l = f.byDay.get(n) || [], v = l.length > 1 ? (l.at(-1).at - l[0].at) / (l.length - 1) / MIN : null;
    return { label: date(n), value: v, tip: `${longDate(n)}\n${v == null ? (f.value(n) ? tr('jeden wpis') : tr('bez wpisów')) : tr`średnio co ${dur(v * MIN)}`}` };
  });
  const known = items.filter(i => i.value != null);
  if (known.length < 3) return '';
  const top = Math.max(...known.map(i => i.value));
  return card(tr('Odstęp między wpisami'), tr('Średnia przerwa w ciągu dnia, bez nocy. Im wyżej, tym lepiej.'), chart(items, { type: 'line', width: width(wide), title: tr('Średnia przerwa w kolejnych dniach'), fmt: top >= 120 ? v => num(v / 60, 1) + ' h' : v => num(v) + ' min' }), wide ? 'wide' : '');
}

// ---------- dłuższy okres ----------

/** Dni jako kropki i średnia z 7 dni jako linia. */
function rolling(f, a) {
  const from = Math.max(f.first, a, f.t - 364), end = f.t - 1;
  if (f.h.type === 'check' || end - f.first < 13) return '';
  const list = range(Math.min(from, end - 6), end), W = width(true), H = 240, left = 48, right = 14, top = 14, bottom = 26;
  const avg = n => { const d = range(Math.max(f.first, n - 6), n); return mean(d.map(f.value)); };
  const p = !f.bad && L.planOn(f.h, f.t), goal = p && p.freq === 'daily' ? p.target : 0;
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
    return { x: x(n), y: y(avg(n)), d: dot(x(n), y(avg(n)), 5), tip: tr`${longDate(n)}\n${show(f.h, round(f.value(n)))}\nśrednia z 7 dni: ${show(f.h, round(avg(n)))}` };
  });
  const last = avg(end), before = avg(end - 7);
  return card('Trend', tr`Średnia z ostatnich 7 pełnych dni: <b class="white">${esc(show(f.h, round(last)))}</b> dziennie, tydzień wcześniej: ${dotted(`<b class="white">${esc(show(f.h, round(before)))}</b>`)}`, svg('roll', W, H, tr('Wartości dzienne i średnia z 7 dni'), g)
    + `<p class="keys">${key('k-dot', tr('dzień'))}${key('k-line', tr('średnia z 7 dni'))}${goal ? key('k-dash', tr`cel ${esc(amount(f.h, goal))}`) : ''}</p>`, 'wide');
}

/** Suma narastająco: ten miesiąc na tle poprzednich. */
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
    for (const q of p) points.push({ x: x(q.d), y: y(q.s), tip: tr`${date(q.n)}\nod początku miesiąca: ${check ? days(q.s) : show(f.h, round(q.s))}` });
    ends.push({ name: m.name, now: !i, y: y(e.s) });
  });
  ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 14); });
  for (let i = ends.length - 1, lim = H - bottom; i >= 0; i--) { ends[i].y = Math.min(ends[i].y, lim); lim = ends[i].y - 14; }
  g += main + ends.map(e => text(W - right + 10, e.y + 4, e.name, 'start', e.now ? 'axis strong' : 'axis')).join('');
  pickers.set('months', nearest(points));
  const d0 = f.t - months[0].a, before = months[1].whole ? months[1].pts[Math.min(d0, months[1].pts.length - 1)].s : null, word = v => esc(check ? days(v) : show(f.h, round(v)));
  return card(tr('Wyścig miesięcy'), tr`Suma od początku miesiąca.${before == null ? '' : ` ${tr`Teraz <b class="white">${word(months[0].pts.at(-1).s)}</b>, miesiąc wcześniej o tej porze ${dotted(`<b class="white">${word(before)}</b>`)}`}`}`, svg('months', W, H, tr('Suma narastająco w kolejnych miesiącach'), g), wide ? 'wide' : '');
}

/** Paski 100%: tygodnie, a przy dłuższej historii miesiące. */
function shares(f, wide) {
  const { h, t } = f, last = f.bad ? t - 1 : t, a = f.bad ? f.from : f.first;
  let names, colors, slot;
  if (f.bad) {
    const top = Math.max(...range(a, last).map(f.value));
    if (!(top > 0)) return '';
    const step = Math.max(top > 4 ? 1 : .5, nice(top / 4)), k = Math.min(4, Math.ceil(top / step)), whole = f.timed.every(r => Number.isInteger(r.amount)) && step >= 1;
    names = ['0', ...range(1, k).map(i => i === k && k * step < top ? tr`ponad ${num((i - 1) * step)}` : step === 1 && whole ? num(i) : whole ? `${num((i - 1) * step + 1)}–${num(i * step)}` : tr`do ${num(i * step)}`)];
    colors = [5, 3, 2, 1, 0].slice(0, k + 1).map(i => BAND_COLORS[i]);
    slot = n => Math.min(k, Math.ceil(f.value(n) / step - 1e-9));
  } else {
    names = h.type === 'check' ? [tr('niezrobione'), tr('zrobione')] : [tr('bez wpisu'), tr('część celu'), tr('cel'), tr('ponad 150% celu')];
    colors = (h.type === 'check' ? [0, 3] : [0, 2, 3, 5]).map(i => BAND_COLORS[i]);
    slot = n => { const v = L.entry(h, n).value, goal = L.planOn(h, n).target; return h.type === 'check' ? +L.isDone(h, n) : L.isDone(h, n) ? (v >= goal * 1.5 ? 3 : 2) : v > 0 ? 1 : 0; };
  }
  const list = range(a, last).filter(n => f.bad || (L.isDue(h, n) && !L.entry(h, n).skipped && (n < t || L.isDone(h, n))));
  if (list.length < 7) return '';
  const weekly = last - a < 70, of = n => weekly ? L.monday(n) : L.firstOfMonth(L.yearOf(n), L.monthOf(n)), rows = new Map();
  for (const n of list) { const k = of(n), r = rows.get(k) || Array(names.length).fill(0); r[slot(n)]++; rows.set(k, r); }
  const out = [...rows].slice(-10).reverse().map(([k, counts]) => ({ name: weekly ? date(k) : date(k).slice(0, 7), long: weekly ? `${date(k)} – ${date(k + 6)}` : date(k).slice(0, 7), strong: k === of(t), counts }));
  // części, które nigdy nie wystąpiły, tylko zaśmiecałyby legendę
  const used = names.map((_, i) => i).filter(i => out.some(r => r.counts[i])), only = l => used.map(i => l[i]);
  return card(f.bad ? tr('Lżejsze i cięższe dni') : tr('Jak wychodzi cel'), `${f.bad ? tr`Udział dni według ilości${h.unit ? ` (${esc(h.unit)})` : ''}` : tr('Udział dni według wyniku')}, ${weekly ? tr('tydzień po tygodniu') : tr('miesiąc po miesiącu')}`,
    stacked(out.map(r => ({ ...r, counts: only(r.counts) })), only(names), only(colors), tr('Udział dni w kolejnych okresach'), { wide, left: weekly ? 82 : 62, total: tr('Dni') }), wide ? 'wide' : '');
}

// ---------- serie i rekordy (zwykłe nawyki) ----------

const UNIT = { d: [tr('dzień'), tr('dni'), tr('dni')], w: [tr('tydzień'), tr('tygodnie'), tr('tygodni')], m: [tr('miesiąc'), tr('miesiące'), tr('miesięcy')] };
/** Długość serii po każdym okresie: [{start, end, v, kind}]. */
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
  const x0 = list[0].start, x1 = list.at(-1).end + 1, x = n => left + (W - left - right) * (n - x0) / (x1 - x0), y = v => top + (H - top - bottom) * (1 - v / roof), unit = v => `${num(v)} ${plural(v, ...UNIT[list[0].kind])}`;
  let g = '', d = `M${left} ${y(0)}`;
  for (let v = 0; v <= roof; v += step) g += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, num(v), 'end');
  // seria rośnie skosem, a zerwana spada pionowo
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
    return { x: cx, y: y(u.v), d: dot(x(u.end + 1), y(u.v), 5), tip: tr`${u.start === u.end ? longDate(u.start) : `${date(u.start)} – ${date(u.end)}`}\n${u.skipped ? tr('pominięte, ') : u.pending ? tr('w toku, ') : u.done ? '' : tr('seria zerwana, ')}seria: ${unit(u.v)}` };
  });
  const broken = list.filter((u, i) => i && !u.v && list[i - 1].v).length;
  return card(tr('Krajobraz serii'), broken ? tr`Każda góra to seria. W tym czasie urwała się <b class="white">${num(broken)} ${plural(broken, 'raz', 'razy', 'razy')}</b>.` : tr('Każda góra to seria. W tym czasie ani razu się nie urwała.'), svg('streak', W, H, tr('Długość serii w czasie'), g), wide ? 'wide' : '');
}

export const facet = (label, value, sub) => `<li><span>${label}</span><b>${value}</b><small>${sub || ''}</small></li>`;
function best(list, value, sign = 1) { return list.length ? list.reduce((m, n) => value(n) * sign > value(m) * sign ? n : m) : null; }

function records(f, wide) {
  const { h, t } = f, out = [], full = range(f.from, t - 1);
  if (f.bad) {
    if (!full.length) return '';
    const min = best(full, f.value, -1), max = best(range(f.first, t), f.value), withFirst = full.filter(n => f.byDay.has(n)), late = best(withFirst, n => minuteOf(f.byDay.get(n)[0].at));
    if (full.length > 1) out.push(facet(tr('Najlżejszy dzień'), esc(show(h, f.value(min))), longDate(min)));
    out.push(facet(tr('Najcięższy dzień'), esc(show(h, f.value(max))), longDate(max)));
    const g = f.timed.slice(1).map((r, i) => [f.timed[i].at, r.at]).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    if (g) out.push(facet(tr('Najdłuższa przerwa'), dur(g[1] - g[0]), `${moment(g[0])} – ${moment(g[1])}`));
    if (withFirst.length > 2) out.push(facet(tr('Najpóźniejszy pierwszy wpis'), time(f.byDay.get(late)[0].at), longDate(late)));
    // najwięcej w ciągu 60 minut
    let peak = 0, when = null;
    for (let i = 0, j = 0, s = 0; i < f.timed.length; i++) { s += f.timed[i].amount; while (f.timed[i].at - f.timed[j].at >= 60 * MIN) s -= f.timed[j++].amount; if (s > peak) { peak = s; when = f.timed[j].at; } }
    if (peak) out.push(facet(tr('Najwięcej w godzinę'), esc(show(h, round(peak))), tr`od ${moment(when)}`));
  } else {
    const check = h.type === 'check', line = streakLine(h, t), top = best(line.map((_, i) => i), i => line[i].v), done = range(f.first, t).filter(n => check ? L.isDone(h, n) : f.value(n) > 0);
    if (!done.length) return '';
    if (top != null && line[top].v) out.push(facet(tr('Najdłuższa seria'), `${num(line[top].v)} ${plural(line[top].v, ...UNIT[line[top].kind])}`, `${date(line.slice(0, top + 1).findLast((u, i, a) => u.v && (!i || !a[i - 1].v))?.start ?? line[top].start)} – ${date(Math.min(t, line[top].end))}`));
    const week = n => range(n, Math.min(t, n + 6)).reduce((s, d) => s + (check ? +L.isDone(h, d) : f.value(d)), 0), weeks = [...new Set(done.map(L.monday))], bw = best(weeks, week), word = v => esc(check ? days(v) : show(h, round(v)));
    if (!check) { const d = best(done, f.value); out.push(facet(tr('Najlepszy dzień'), word(f.value(d)), longDate(d))); }
    out.push(facet(tr('Najlepszy tydzień'), word(week(bw)), `${date(bw)} – ${date(bw + 6)}`));
    const s = state.sessions.filter(x => x.h === h.id).sort((a, b) => b.seconds - a.seconds)[0];
    if (s) out.push(facet(tr('Najdłuższa sesja'), dur(s.seconds * 1000), moment(s.started)));
    const total = check ? done.length : range(f.first, t).reduce((a, n) => a + f.value(n), 0), unit = h.type === 'time' ? 60 : 1, steps = check ? [7, 14, 30, 50, 100, 150, 200, 300, 365, 500, 750, 1000, 1500, 2000, 3000] : range(0, 9).flatMap(e => [1, 2.5, 5].map(m => m * 10 ** e));
    const next = steps.map(v => v * unit).find(v => v > total + L.EPS), span = Math.min(30, t - f.first + 1), pace = range(t - span + 1, t).reduce((a, n) => a + (check ? +L.isDone(h, n) : f.value(n)), 0) / span;
    if (next && total && !L.isGoal(h)) out.push(`<li class="goalrow"><span>${tr`Następny próg: ${word(next)}</span>${bar(total / next)}<small>masz ${word(total)}${pace > 0 && (next - total) / pace < 3650 ? tr`, w obecnym tempie ok. ${date(t + Math.max(1, Math.ceil((next - total) / pace)))}` : ''}`}</small></li>`);
  }
  return card(tr('Rekordy'), '', `<ul class="facets">${out.join('')}</ul>`, wide ? 'wide' : '');
}

// ---------- powiązania ----------

const NEED = 14, SIDE = 5;
/** Pary „w dni z A kontra bez A” z różnicą zbyt dużą na przypadek (test Welcha). one = tylko wpływ na ten nawyk. */
function links(habits, t, one = null) {
  const list = habits.filter(h => h.type !== 'run' && !(h.archived) && !L.isGoal(h)).map(h => facts(h, t)), out = [];
  const did = f => n => f.bad ? f.value(n) > 0 : L.isDone(f.h, n), known = (f, n) => n >= f.from && (f.bad || (L.planOn(f.h, n) && !L.entry(f.h, n).skipped && (L.isDue(f.h, n) || L.planOn(f.h, n).freq !== 'days')));
  for (const b of list) {
    if (one && b.h !== one) continue;
    for (const a of list) {
      if (a === b) continue;
      const yes = [], no = [];
      for (let n = Math.max(a.from, b.from, t - 180); n < t; n++) if (known(a, n) && known(b, n)) (did(a)(n) ? yes : no).push(b.bad ? b.value(n) : +L.isDone(b.h, n));
      if (yes.length < SIDE || no.length < SIDE || yes.length + no.length < NEED) continue;
      const m1 = mean(yes), m0 = mean(no), v = (l, m) => l.reduce((s, x) => s + (x - m) ** 2, 0) / (l.length - 1), se = Math.sqrt(v(yes, m1) / yes.length + v(no, m0) / no.length), z = se ? Math.abs(m1 - m0) / se : m1 === m0 ? 0 : 9;
      if (z >= 3.2) out.push({ a, b, m1, m0, z, yes: yes.length, no: no.length });
    }
  }
  // z pary A→B i B→A zostaje wyraźniejsza
  const seen = new Set();
  return out.sort((x, y) => y.z - x.z).filter(l => { const k = [l.a.h.id, l.b.h.id].sort().join(); return !seen.has(k) && seen.add(k); }).slice(0, 4);
}

export function linkCard(habits, t, one = null) {
  const found = links(habits, t, one);
  if (!found.length) return '';
  const val = (l, v) => l.b.bad ? esc(show(l.b.h, round(v))) : pct(v);
  return card(tr('Powiązania'), tr('Różnice, które trudno uznać za przypadek. Pokazują, co idzie w parze, a nie co jest przyczyną.'), `<ul class="links">${found.map(l => {
    const top = Math.max(l.m1, l.m0), name = `${esc(l.a.h.icon)} ${esc(l.a.h.name)}`;
    const row = (label, v, n) => `<div><small>${label} (${days(n)})</small>${bar(top ? v / top : 0)}<b>${val(l, v)}</b></div>`;
    return `<li style="--c:${l.b.h.color}"><p><b class="white">${esc(l.b.h.icon)} ${esc(l.b.h.name)}</b> ${l.b.bad ? tr('dziennie') : tr('zaliczone')}</p>${row(tr`dni z: ${name}`, l.m1, l.yes)}${row(tr`dni bez: ${name}`, l.m0, l.no)}</li>`;
  }).join('')}</ul>`, 'wide');
}

/** Ostatnie dni wszystkich nawyków jeden pod drugim. */
export function mosaic(habits, t) {
  const n = small() ? 14 : 30, list = habits.filter(h => h.type !== 'run' && !h.archived && !L.isGoal(h)), cols = range(t - n + 1, t);
  if (list.length < 2) return '';
  const cell = (f, d) => {
    if (d < f.first || (!f.bad && !L.planOn(f.h, d))) return '<i class="none"></i>';
    const e = f.bad ? null : L.entry(f.h, d), v = f.value(d), p = f.bad ? v / f.top : L.progress(f.h, d), off = e?.skipped || (!f.bad && !v && !L.isDue(f.h, d));
    return `<i class="${off ? 'none' : `l${p <= 0 ? 0 : p >= 1 ? 4 : p >= .67 ? 3 : p >= .34 ? 2 : 1}`}" data-tip="${esc(`${f.h.name}\n${longDate(d)}\n${e?.skipped ? tr('pominięte') : f.h.type === 'check' ? (v ? tr('zrobione') : off ? tr('dzień bez obowiązku') : tr('nie zrobione')) : show(f.h, round(v))}`)}"></i>`;
  };
  return card(tr('Mozaika'), tr`Ostatnie ${days(n)}, nawyk po nawyku. Im mocniejszy kolor, tym bliżej celu, a przy złych nawykach: tym więcej.`, `<div class="mosaic" style="--n:${n}">${list.map(h => {
    const f = facts(h, t); f.top = Math.max(1e-9, ...cols.map(f.value));
    return `<a href="#statystyki/${h.id}"><span class="emoji">${esc(h.icon)}</span><span class="name">${esc(h.name)}</span></a><div style="--c:${h.color}">${cols.map(d => cell(f, d)).join('')}</div>`;
  }).join('')}</div><p class="keys spread"><span>${date(cols[0])}</span><span>${date(t)}</span></p>`, 'wide');
}

// ---------- układ ----------

/** Karty na pół szerokości; ostatnia nieparzysta zajmuje cały wiersz. */
export function pack(makers) {
  const ready = makers.filter(m => m(false));
  return ready.map((m, i) => m(i === ready.length - 1 && ready.length % 2 === 1)).join('');
}

/** Czego jeszcze brakuje i kiedy się pojawi. */
function upcoming(f, others) {
  const list = [], add = (name, day) => { if (day > f.t) list.push([name, day]); };
  if (f.timed.length) add(tr('Tydzień w pigułce'), f.first + 7);
  const goal = !f.bad && L.isGoal(f.h);
  if (f.bad) add(tr('Lżejsze i cięższe dni'), f.first + 8);
  else if (L.planOn(f.h, f.t)?.freq === 'daily') add(tr('Jak wychodzi cel'), f.first + 7);
  if (f.h.type !== 'check') add('Trend', f.first + 14);
  if (L.firstOfMonth(L.yearOf(f.t), L.monthOf(f.t)) <= f.first) add(tr('Wyścig miesięcy'), L.firstOfMonth(L.yearOf(f.t), L.monthOf(f.t) + 1));
  if (others && !goal) add(tr('Powiązania z innymi nawykami, jeśli jakieś widać'), f.first + NEED + 1);
  if (!list.length) return '';
  return card(tr('Wkrótce'), tr('Te wykresy potrzebują trochę więcej historii'), `<ul class="soon">${list.sort((a, b) => a[1] - b[1]).map(([n, d]) => `<li><span>${n}</span><b>${date(d)}</b></li>`).join('')}</ul>`, 'wide');
}

/** Zestaw dla jednego nawyku; a = początek wybranego zakresu, own = karty, które widok miał już wcześniej. */
export function habitCharts(h, t, a, own = []) {
  const f = facts(h, t), goal = !f.bad && L.isGoal(h), timed = !f.bad && h.type === 'check' ? null : f;
  return {
    top: pack([...own, w => timed ? todayCurve(f, w) : '', w => f.bad ? '' : landscape(f, a, w), w => records(f, w)]) + (timed ? dayAxis(f) + weekMap(f) : ''),
    more: pack([w => f.bad ? gapSpread(f, w) : '', w => f.bad ? gapTrend(f, w) : '', w => goal ? '' : shares(f, w), w => monthRace(f, w)]) + rolling(f, a) + linkCard(state.habits, t, h) + upcoming(f, state.habits.some(x => x !== h && x.type !== 'run' && !x.archived)),
  };
}
