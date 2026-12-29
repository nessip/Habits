// Charts of the long-term history of a long timer: all runs, race of the years, strip, maps and odds.
import * as L from './logic.js';
import { esc, num, plural, chart, duration, moment, inkOn, pickers, DAYS, DAYS_LONG, MONTHS } from './ui.js';
import { card, width, table } from './stats.js';
import { tr } from './i18n.js';
import { technical } from './design.js';

const HOUR = 3600000, DAY = 86400000;
const measures = n => `${num(n)} ${plural(n, 'run', 'runs')}`;
const yearStart = y => new Date(y, 0, 1).getTime();
const yearOf = ms => new Date(ms).getFullYear();
export const f1 = v => v.toFixed(1);
/** Short time threshold: 45 min, 18 h, 7 days. */
export const edge = ms => ms >= DAY ? `${num(ms / DAY)} ${plural(ms / DAY, 'day', 'days')}` : ms >= HOUR ? `${num(ms / HOUR)} h` : `${num(ms / 60000)} min`;
const LADDER = [...[1, 5, 15, 30].map(m => m * 60000), ...[1, 2, 3, 6, 12, 18].map(h => h * HOUR), ...[1, 2, 3, 5, 7, 14, 30, 60, 180, 365, 1000, 3000].map(d => d * DAY)];

export const svg = (key, W, H, title, body) => `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" ${key ? `data-near="${key}"` : ''}>${body}${key ? '<path class="near" d=""/>' : ''}</svg>`;
export const text = (x, y, s, anchor = 'middle', cls = 'axis') => `<text class="${cls}" x="${f1(x)}" y="${f1(y)}" text-anchor="${anchor}">${esc(s)}</text>`;
export const line = (x1, y1, x2, y2, cls = 'grid') => `<line class="${cls}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`;
export const dot = (x, y, r = 6) => `M${f1(x - r)} ${f1(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
export const key = (cls, label) => `<span><i class="${cls}"></i> ${label}</span>`;

/** The nearest point from the list [{x, y, tip}], no farther than 40 px. */
export function nearest(points) {
  return (x, y) => {
    let best = null, d = 1600;
    for (const p of points) { const e = (p.x - x) ** 2 + (p.y - y) ** 2; if (e < d) { d = e; best = p; } }
    return best && { ...best, d: dot(best.x, best.y) };
  };
}

/** Every run as a point; logarithmic scale, so that hours and months fit together. */
function sky(done, open, now) {
  const W = width(true), H = W < 600 ? 280 : 340, left = 58, right = 14, top = 26, bottom = 26;
  const lens = done.map(r => r.len), lo = Math.max(60000, Math.min(...lens) * .8), hi = Math.max(...lens, open ? now - open.started : 0) * 1.35;
  const t0 = done[0].started, x = t => left + (W - left - right) * (t - t0) / Math.max(1, now - t0);
  const y = v => top + (H - top - bottom) * (1 - Math.log(Math.max(v, lo) / lo) / Math.log(hi / lo));
  let g = '', prev = Infinity;
  for (const v of LADDER.filter(v => v >= lo && v <= hi)) { const at = y(v); if (prev - at < 26) continue; prev = at; g += line(left, at, W - right, at) + text(left - 8, at + 4, edge(v), 'end'); }
  const first = yearOf(t0), span = yearOf(now) - first;
  if (span) { let from = -99; for (let i = 1; i <= span; i++) { const at = x(yearStart(first + i)); if (at - from < 44) continue; from = at; g += line(at, top, at, H - bottom) + text(at, H - 6, first + i, at > W - 30 ? 'end' : 'middle'); } }
  else g += text(left, H - 6, moment(t0).slice(0, 10), 'start') + text(W - right, H - 6, moment(now).slice(0, 10), 'end');

  const points = done.map(r => ({ x: x(r.ended), y: y(r.len), tip: `${duration(r.len)}\n${moment(r.started)} – ${moment(r.ended)}` }));
  let best = 0, path = '', rings = '', records = 0;
  done.forEach((r, i) => {
    if (r.len <= best) return;
    const p = points[i];
    path += path ? `H${f1(p.x)}V${f1(p.y)}` : `M${f1(p.x)} ${f1(p.y)}`;
    rings += dot(p.x, p.y, 4.5);
    p.tip += tr('\na record at that time');
    best = r.len; records++;
  });
  const top1 = points[done.findIndex(r => r.len === best)];
  if (top1) g += `<path class="stars" d="${points.map(p => `M${f1(p.x)} ${f1(p.y)}h0`).join('')}"/><path class="steps" d="${path}H${f1(x(now))}"/><path class="rings" d="${rings}"/>`
    + text(Math.min(Math.max(top1.x, left + 70), W - right - 70), top1.y - 12, tr`Record: ${duration(best).replace(/ \d+ min$/, '')}`, 'middle', 'reflabel');
  if (open) {
    const p = { x: x(now), y: y(now - open.started), tip: tr`${duration(now - open.started)}
running since ${moment(open.started)}` };
    points.push(p);
    g += `<path class="nowdot" d="${dot(p.x, p.y, 6)}"/>`;
  }
  pickers.set('sky', nearest(points));
  return card(tr('Sky of runs'), tr`Every dot is one run: the higher, the longer. The record was broken ${num(records)} ${plural(records, 'time', 'times')}.`,
    svg('sky', W, H, tr('All runs by date and length'), g) + `<p class="keys">${key('k-dot', tr('run'))}${key('k-line', tr('record at the time'))}${open ? key('k-now', tr('running now')) : ''}</p>`, 'wide');
}

/** Running count of runs in each year. */
function race(runs, now, more) {
  const W = width(true), H = W < 600 ? 280 : 320, left = 44, right = 48, top = 14, bottom = 26;
  const cur = yearOf(now), by = new Map();
  for (const r of runs) { const y = yearOf(r.started); by.set(y, [...(by.get(y) || []), r.started]); }
  // a year in which nothing started (one run lasted all year) is a flat line at zero, not a missing line
  for (let y = yearOf(runs[0].started); y <= cur; y++) if (!by.has(y)) by.set(y, []);
  const years = [...by.keys()].sort((a, b) => a - b);
  if (years.length < 2) return '';
  const max = Math.max(...[...by.values()].map(a => a.length)), step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000].find(s => max / s <= 5) || max, roof = Math.ceil(max / step) * step;
  const x = f => left + (W - left - right) * f, y = v => top + (H - top - bottom) * (1 - v / roof);
  const frac = t => { const a = yearStart(yearOf(t)); return (t - a) / (yearStart(yearOf(t) + 1) - a); };
  let g = '';
  for (let v = 0; v <= roof; v += step) g += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, num(v), 'end');
  for (let m = 0; m < 12; m += W < 600 ? 2 : 1) g += text(x((m + .5) / 12), H - 6, MONTHS[m]);
  const points = [], ends = [];
  let main = '';
  for (const yr of years) {
    const list = by.get(yr), stop = yr === cur ? frac(now) : 1;
    // the first year counts from the first run, not from January
    let d = `M${f1(x(yr === years[0] ? frac(list[0]) : 0))} ${f1(y(0))}`;
    list.forEach((t, i) => { const px = x(frac(t)), py = y(i + 1); d += `H${f1(px)}V${f1(py)}`; points.push({ x: px, y: py, tip: tr`${moment(t).slice(0, 10)}
run no. ${i + 1} of ${yr}` }); });
    d += `H${f1(x(stop))}`;
    if (yr === cur) main = `<path class="line" d="${d}"/><path class="nowdot" d="${dot(x(stop), y(list.length), 4.5)}"/>`; else g += `<path class="ghost" d="${d}"/>`;
    ends.push({ yr, at: y(list.length), y: y(list.length) });
  }
  // year labels at the ends of the lines, spread out so that they don't overlap
  ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 14); });
  for (let i = ends.length - 1, lim = H - bottom; i >= 0; i--) { ends[i].y = Math.min(ends[i].y, lim); lim = ends[i].y - 14; }
  g += main + ends.map(e => text(W - right + 10, e.y + 4, e.yr, 'start', e.yr === cur ? 'axis strong' : 'axis')).join('');
  pickers.set('race', nearest(points));
  const then = new Date(now); then.setFullYear(cur - 1);
  const mine = by.get(cur)?.length || 0, before = runs[0].started < yearStart(cur - 1) + 31 * DAY ? by.get(cur - 1).filter(t => t <= then).length : null;
  return card(tr('Race of the years'), tr`Number of runs from the start of the year. ${more ? tr('The higher the line, the better.') : tr('The flatter the line, the better.')}${before != null ? ` ${tr`${cur}: <b class="white">${num(mine)}</b>, a year earlier at this point: <b class="white">${num(before)}</b>.`}` : ''}`,
    svg('race', W, H, tr('Running number of runs in each year'), g), 'wide');
}

/** Years as strips: the color shows the length of the run that was going on. */
function tape(runs, lens, now) {
  const sorted = [...lens].sort((a, b) => a - b), days = sorted[Math.floor(sorted.length * .95)] >= DAY;
  const marks = days ? [1, 2, 4, 7].map(d => d * DAY) : [1, 3, 6, 12].map(h => h * HOUR);
  const W = width(true), left = 44, row = W < 600 ? 24 : 28, tall = row - 8, y0 = yearOf(runs[0].started), y1 = yearOf(now), H = (y1 - y0 + 1) * row + 24;
  const x = t => { const a = yearStart(yearOf(t)); return left + (W - left) * (t - a) / (yearStart(yearOf(t) + 1) - a); };
  const paths = Array(5).fill('');
  const box = (a, b, yr) => { const xa = x(a), xb = b >= yearStart(yr + 1) ? W : x(b), w = Math.max(.6, xb - xa - (xb - xa > 4 ? 1 : .4)); return `M${xa.toFixed(2)} ${(y1 - yr) * row}h${w.toFixed(2)}v${tall}h${(-w).toFixed(2)}z`; };
  const parts = (r, f) => { const b = r.ended ?? now; for (let yr = yearOf(r.started); yr <= yearOf(b); yr++) f(Math.max(r.started, yearStart(yr)), Math.min(b, yearStart(yr + 1)), yr); };
  for (const r of runs) { const l = marks.filter(m => (r.ended ?? now) - r.started >= m).length; parts(r, (a, b, yr) => { if (b > a) paths[l] += box(a, b, yr); }); }
  let g = '';
  for (let yr = y0; yr <= y1; yr++) g += `<rect class="lane" x="${left}" y="${(y1 - yr) * row}" width="${W - left}" height="${tall}"/>` + text(left - 8, (y1 - yr) * row + tall / 2 + 4, yr, 'end', yr === y1 ? 'axis strong' : 'axis');
  g += paths.map((d, i) => d && `<path class="cell l${i}" d="${d}"/>`).join('');
  for (let m = 0; m < 12; m += W < 600 ? 2 : 1) g += text(left + (W - left) * (m + .5) / 12, H - 4, MONTHS[m]);
  pickers.set('tape', (px, py) => {
    const yr = y1 - Math.floor(py / row);
    if (yr < y0 || yr > y1 || px < left) return null;
    const a = yearStart(yr), t = a + (yearStart(yr + 1) - a) * (px - left) / (W - left);
    const r = runs.findLast(r => r.started <= t);
    if (!r || t > now || (r.ended ?? now) < t) return null;
    let d = '';
    parts(r, (p, q, k) => { if (q > p) d += box(p, q, k); });
    return { x: px, y: (y1 - yr) * row, d, tip: `${duration((r.ended ?? now) - r.started)}\n${moment(r.started)} – ${r.ended == null ? tr('running') : moment(r.ended)}` };
  });
  const names = [tr`below ${days ? tr('1 day') : '1 h'}`, ...marks.map((m, i) => i < 3 ? `${m / (days ? DAY : HOUR)}–${edge(marks[i + 1])}` : tr`over ${edge(m)}`)];
  return card(tr('Tape of time'), tr('Every year is one tape and every segment is one run. The brighter, the longer.'),
    svg('tape', W, H, tr('Runs along each year'), g) + `<p class="keys">${names.map((n, i) => key(`l${i}`, n)).join('')}</p>`, 'wide');
}

/** Color of a map cell (0–1) and a readable text color on top of it. */
function shade(hex, p) {
  // the background is --cell; the technical look also tones the color down with --tone
  const tone = (v, k) => technical ? v * .66 + [195, 205, 214][k] * .34 : v, cell = technical ? [26, 39, 52] : [43, 44, 55];
  const mix = [1, 3, 5].map((i, k) => Math.round(tone(parseInt(hex.slice(i, i + 2), 16), k) * p + cell[k] * (1 - p)).toString(16).padStart(2, '0')).join('');
  return `fill="#${mix}" data-ink="${inkOn('#' + mix)}"`;
}
/** Grid of cells: rows [{name, cells: [{v, text, tip}|null]}]; intensity by rank among the values, or given directly. */
export function grid(title, cols, rows, color, { cell = 30, rank = false, every = 1 } = {}) {
  const W = width(true), left = 44, cw = (W - left) / cols.length, H = rows.length * cell + 22;
  const all = rows.flatMap(r => r.cells.filter(c => c?.v).map(c => c.v)).sort((a, b) => a - b), max = all.at(-1) || 1;
  const p = v => !v ? 0 : .14 + .86 * (rank ? (all.lastIndexOf(v) + 1) / all.length : v / max);
  return svg('', W, H, title, rows.map((r, i) => text(left - 8, i * cell + cell / 2 + 3, r.name, 'end') + r.cells.map((c, j) => {
    if (!c) return '';
    const s = shade(color, p(c.v)), ink = s.match(/data-ink="(.*?)"/)[1], x = left + j * cw, at = `x="${f1(x + 1)}" y="${i * cell + 1}" width="${f1(cw - 2)}" height="${cell - 2}" rx="4"`;
    return `<rect ${at} ${s.replace(/ data-ink.*/, '')}/>${c.text ? `<text class="celltext" fill="${ink}" x="${f1(x + cw / 2)}" y="${i * cell + cell / 2 + 4}" text-anchor="middle">${c.text}</text>` : ''}<rect class="cellhit" ${at} data-tip="${esc(c.tip)}"/>`;
  }).join('')).join('') + cols.map((c, j) => j % every ? '' : text(left + (j + .5) * cw, H - 4, c)).join(''));
}

/**
 * A month is rated by the number of runs that ended in it, not those that started: a single run lasting the whole month is zero.
 * By default fewer is better; with the "More is better" setting (more) it is the other way round.
 * The color depends on the pace, not the count itself, so that an incomplete month is rated like a full one.
 */
function months(runs, now, color, more) {
  const y0 = yearOf(runs[0].started), y1 = yearOf(now), rows = [];
  for (let y = y1; y >= y0; y--) rows.push({ name: y, cells: MONTHS.map((_, m) => {
    const a = new Date(y, m, 1).getTime(), b = new Date(y, m + 1, 1).getTime();
    if (a > now || b <= runs[0].started) return null;
    const inside = runs.filter(r => r.started < b && (r.ended ?? now) >= a), ends = inside.filter(r => r.ended != null && r.ended < b).length;
    const covered = inside.reduce((s, r) => s + Math.min(r.ended ?? now, b) - Math.max(r.started, a), 0);
    // a month without runs is missing data, not a success; in the current month a run in progress is enough
    if (!more && !ends && covered < DAY && !(b > now && inside.some(r => r.ended == null))) return null;
    const days = Math.max(DAY, Math.min(b, now) - Math.max(a, runs[0].started));
    const v = more ? ends / days : ends ? covered / ends : Number.MAX_SAFE_INTEGER;
    const best = inside.length ? tr`
longest in this period: ${duration(Math.max(...inside.map(r => (r.ended ?? now) - r.started)))}` : '';
    return { v, text: num(ends), tip: `${y}/${String(m + 1).padStart(2, '0')}\n${ends ? tr`finished: ${measures(ends)}` : tr('no run ended')}${best}` };
  }) });
  return card(tr('Month map'), more ? tr('How many runs ended in a month. The more, the better and the stronger the color.') : tr('How many runs ended in a month. The fewer, the better and the stronger the color.'), grid(tr('Number of finished runs in each month'), MONTHS, rows, color, { rank: true, every: width(true) < 600 ? 2 : 1 }), 'wide');
}

function week(done, color) {
  const n = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of done) { const d = new Date(r.ended); n[(d.getDay() + 6) % 7][d.getHours()]++; }
  const hh = h => String(h).padStart(2, '0') + ':00';
  let best = [0, 0];
  n.forEach((r, d) => r.forEach((v, h) => { if (v > n[best[0]][best[1]]) best = [d, h]; }));
  return card(tr('Week at a glance'), tr`When runs end. Most often: <b class="white">${DAYS_LONG[best[0]]}, ${hh(best[1])}–${hh((best[1] + 1) % 24)}</b>.`,
    grid(tr('End of a run by day of the week and hour'), Array.from({ length: 24 }, (_, h) => String(h)), n.map((r, d) => ({ name: DAYS[d], cells: r.map((v, h) => ({ v, tip: `${DAYS_LONG[d]}, ${hh(h)}–${hh((h + 1) % 24)}\n${measures(v)}` })) })), color, { every: width(true) < 600 ? 3 : 1, cell: 26 }), 'wide');
}

function spread(lens) {
  const s = [...lens].sort((a, b) => a - b), n = s.length;
  let edges = LADDER.filter(v => s.filter(l => l < v).length > n * .02 && v <= s[n - 1]);
  while (edges.length > 11) edges = edges.filter((_, i) => i === 0 || i % 2 === 0);
  const b = [0, ...edges], count = b.map((v, i) => s.filter(l => l >= v && l < (b[i + 1] ?? Infinity)).length);
  const short = v => edge(v).replace(/ (dzień|dni|days?)/, ' d').replace(' min', 'm').replace(' h', 'h').replace(' d', 'd');
  const name = i => i === 0 ? (b[1] ? tr`below ${edge(b[1])}` : tr('all')) : b[i + 1] ? tr`from ${edge(b[i])} to ${edge(b[i + 1])}` : tr`at least ${edge(b[i])}`;
  return card(tr('How long they last'), `${tr`Half of the runs last longer than <b class="white">${duration(s[Math.floor(n / 2)])}`}</b>`,
    chart(b.map((v, i) => ({ label: i === 0 && b[1] ? '<' + short(b[1]) : short(v) + '+', value: count[i], tip: `${name(i)}\n${measures(count[i])} (${num(count[i] / n * 100, 1)}%)` })), { width: width(), title: tr('Distribution of run lengths') }));
}

/** What share of the runs lasted at least a given time. */
function chances(done, open, now) {
  const s = done.map(r => r.len).sort((a, b) => a - b), n = s.length, W = width(), H = 210, left = 48, right = 14, top = 20, bottom = 24;
  const cur = open ? now - open.started : 0, lo = Math.max(60000, s[Math.floor(n * .02)] * .7), hi = Math.max(s[n - 1], cur) * 1.1;
  const x = v => left + (W - left - right) * Math.log(Math.max(v, lo) / lo) / Math.log(hi / lo), y = p => top + (H - top - bottom) * (1 - p);
  const alive = v => s.filter(l => l >= v).length;
  let g = [0, .5, 1].map(p => line(left, y(p), W - right, y(p)) + text(left - 8, y(p) + 4, `${p * 100}%`, 'end')).join(''), from = -99;
  for (const v of LADDER.filter(v => v >= lo && v <= hi)) { const at = x(v); if (at - from < 52 || at > W - 24) continue; from = at; g += text(at, H - 6, edge(v)); }
  let d = `M${left} ${f1(y(1))}`;
  s.forEach((l, i) => { if (l !== s[i + 1]) d += `H${f1(x(l))}V${f1(y((n - i - 1) / n))}`; });
  g += `<path class="area" d="${d}V${y(0)}H${left}z"/><path class="line" d="${d}"/>`;
  let note = tr('Share of runs that lasted to a given length');
  if (open && cur >= lo) {
    const here = alive(cur), more = alive(cur + DAY), end = x(cur) > W - 80;
    g += line(x(cur), top - 4, x(cur), y(0), 'ref') + `<path class="nowdot" d="${dot(x(cur), y(here / n), 5)}"/>` + text(x(cur) + (end ? -8 : 8), top + 4, tr('now'), end ? 'end' : 'start', 'reflabel');
    note = here ? tr`<b class="white">${num(here / n * 100, 1)}%</b> of runs lasted to the current length, and <b class="white">${num(more / here * 100, 0)}%</b> of those made it through another day` : tr('No run has lasted this long yet');
  }
  pickers.set('odds', px => {
    if (px < left || px > W - right) return null;
    const v = lo * (hi / lo) ** ((px - left) / (W - left - right)), a = alive(v);
    return { x: px, y: y(a / n), d: dot(px, y(a / n), 5), tip: tr`at least ${duration(v).replace(/ \d+ s$/, '')}
${num(a / n * 100, 1)}% (${measures(a)})` };
  });
  return card(tr('How many lasted'), note, svg('odds', W, H, tr('Percentage of runs that lasted to a given length'), g));
}

/** Description of a year without new runs, entered by a run from the previous year. */
export const carried = (r, year) => r.ended == null ? tr`running since ${moment(r.started).slice(0, 10)}`
  : yearOf(r.ended) > year ? tr`the whole year in a run since ${moment(r.started).slice(0, 10)}` : tr`lasted ${moment(r.started).slice(0, 10)} – ${moment(r.ended).slice(0, 10)}`;

// Short runs (almost everything below a day) have finer thresholds.
const BANDS = [24, 48, 72, 100, 168], SHORT_BANDS = [1, 3, 6, 12, 24];
// From a muted purple to a light green: the longer the run, the lighter the shade.
export const BAND_COLORS = ['#4b4668', '#6d5fa8', '#4a86c5', '#45b3a4', '#93d6a0', '#eae3a0'];

/**
 * 100% bars, one per row: rows [{name, strong, counts, empty: {text, tip}}], names and colors for the successive parts.
 * A row without data shows the text from empty instead of an empty bar.
 */
export function stacked(rows, names, colors, title, { wide = true, left = 44, head = tr('Period'), total = tr('Total') } = {}) {
  const W = width(wide), row = 34, tall = 26, H = rows.length * row + 18, share = v => num(v * 100, 1) + '%';
  let g = '';
  rows.forEach((r, k) => {
    const top = k * row, all = r.counts.reduce((a, b) => a + b, 0);
    g += text(left - 8, top + tall / 2 + 4, r.name, 'end', r.strong ? 'axis strong' : 'axis');
    if (!all) {
      const at = `x="${left}" y="${top}" width="${W - left}" height="${tall}" rx="4"`;
      g += `<rect class="${r.empty?.tip ? 'lane carry' : 'lane'}" ${at}/>` + (r.empty ? text(left + 12, top + tall / 2 + 4, r.empty.text, 'start', r.empty.tip ? 'axis strong' : 'axis') : '')
        + (r.empty?.tip ? `<rect class="cellhit" ${at} data-tip="${esc(r.empty.tip)}"/>` : '');
      return;
    }
    let x = left;
    r.counts.forEach((c, i) => {
      if (!c) return;
      const w = (W - left) * c / all, label = share(c / all), at = `x="${f1(x)}" y="${top}" width="${f1(Math.max(1, w - (w > 5 ? 2 : .5)))}" height="${tall}" rx="${w > 10 ? 4 : 0}"`;
      g += `<rect ${at} fill="${colors[i]}"/>` + (w > label.length * 7 + 8 ? `<text class="celltext" fill="${BAND_COLORS.indexOf(colors[i]) < 2 ? '#fff' : '#000'}" x="${f1(x + w / 2 - 1)}" y="${top + tall / 2 + 4}" text-anchor="middle">${label}</text>` : '')
        + `<rect class="cellhit" ${at} data-tip="${esc(tr`${r.long || r.name}, ${names[i]}
${label} (${num(c)} of ${num(all)})`)}"/>`;
      x += w;
    });
  });
  for (const p of [0, .5, 1]) g += text(left + (W - left) * p, H - 4, `${p * 100}%`, p === 0 ? 'start' : p === 1 ? 'end' : 'middle');
  return `<p class="keys bandkeys">${names.map((n, i) => `<span><i style="background:${colors[i]}"></i> ${n}</span>`).join('')}</p>` + svg('', W, H, title, g)
    + table([head, total, ...names], rows.map(r => { const all = r.counts.reduce((a, b) => a + b, 0); return [r.name, num(all), ...r.counts.map(c => all ? share(c / all) : '–')]; }));
}

/** One bar per year: what share of the runs fell into each length range. */
function bands(done, runs, now) {
  const lens = done.map(r => r.len).sort((a, b) => a - b), marks = lens[Math.floor(lens.length * .95)] >= DAY ? BANDS : SHORT_BANDS;
  const names = marks.map((m, i) => i ? `${marks[i - 1]}–${m} h` : tr`below ${m} h`).concat(tr`from ${marks.at(-1)} h`);
  const rows = L.runsByYear(runs, now).map(({ year, carry }) => {
    const counts = Array(marks.length + 1).fill(0), last = runs.at(-1);
    for (const r of done) if (yearOf(r.started) === year) counts[marks.filter(m => r.len >= m * HOUR).length]++;
    // a year without a finished run: describes what was going on then
    const r = carry || (last.ended == null && yearOf(last.started) === year ? last : null);
    return { name: year, strong: year === yearOf(now), counts, empty: r ? { text: carried(r, year), tip: `${moment(r.started)} – ${r.ended == null ? tr('running') : moment(r.ended)}\n${duration((r.ended ?? now) - r.started)}` } : { text: tr('no runs') } };
  });
  return card(tr('How the length changes'), tr('Share of short and long runs in each year. A run belongs to the year it started in.'),
    stacked(rows, names, BAND_COLORS, tr('Share of length ranges in each year'), { head: tr('Year'), total: tr('Runs') }), 'wide');
}

/** The charts appear from the tenth finished run on: { big, small, week }. */
export function runCharts(h, now) {
  const done = h.runs.filter(r => r.ended != null).map(r => ({ ...r, len: r.ended - r.started })), open = h.runs.find(r => r.ended == null);
  if (done.length < 10) return { big: '', small: '', week: '' };
  const lens = done.map(r => r.len), long = now - done[0].started > 60 * DAY;
  return {
    big: sky(done, open, now) + race(h.runs, now, h.more) + (long ? tape(h.runs, lens, now) + months(h.runs, now, h.color, h.more) : '') + bands(done, h.runs, now),
    small: spread(lens) + chances(done, open, now),
    week: week(done, h.color),
  };
}
