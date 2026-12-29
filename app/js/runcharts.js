// Wykresy wieloletniej historii licznika przerwy: wszystkie pomiary, wyścig lat, taśma, mapy i szanse.
import * as L from './logic.js';
import { esc, num, plural, chart, duration, moment, inkOn, pickers, DAYS, DAYS_LONG, MONTHS } from './ui.js';
import { card, width, table } from './stats.js';
import { tr } from './i18n.js';

const HOUR = 3600000, DAY = 86400000;
const measures = n => `${num(n)} ${plural(n, 'pomiar', 'pomiary', 'pomiarów')}`;
const yearStart = y => new Date(y, 0, 1).getTime();
const yearOf = ms => new Date(ms).getFullYear();
export const f1 = v => v.toFixed(1);
/** Krótki próg czasu: 45 min, 18 h, 7 dni. */
export const edge = ms => ms >= DAY ? `${num(ms / DAY)} ${plural(ms / DAY, 'dzień', 'dni', 'dni')}` : ms >= HOUR ? `${num(ms / HOUR)} h` : `${num(ms / 60000)} min`;
const LADDER = [...[1, 5, 15, 30].map(m => m * 60000), ...[1, 2, 3, 6, 12, 18].map(h => h * HOUR), ...[1, 2, 3, 5, 7, 14, 30, 60, 180, 365, 1000, 3000].map(d => d * DAY)];

export const svg = (key, W, H, title, body) => `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" ${key ? `data-near="${key}"` : ''}>${body}${key ? '<path class="near" d=""/>' : ''}</svg>`;
export const text = (x, y, s, anchor = 'middle', cls = 'axis') => `<text class="${cls}" x="${f1(x)}" y="${f1(y)}" text-anchor="${anchor}">${esc(s)}</text>`;
export const line = (x1, y1, x2, y2, cls = 'grid') => `<line class="${cls}" x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}"/>`;
export const dot = (x, y, r = 6) => `M${f1(x - r)} ${f1(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
export const key = (cls, label) => `<span><i class="${cls}"></i> ${label}</span>`;

/** Najbliższy punkt z listy [{x, y, tip}], nie dalej niż 40 px. */
export function nearest(points) {
  return (x, y) => {
    let best = null, d = 1600;
    for (const p of points) { const e = (p.x - x) ** 2 + (p.y - y) ** 2; if (e < d) { d = e; best = p; } }
    return best && { ...best, d: dot(best.x, best.y) };
  };
}

/** Każdy pomiar jako punkt; skala logarytmiczna, żeby godziny i miesiące zmieściły się razem. */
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
    p.tip += tr('\nrekord w tamtej chwili');
    best = r.len; records++;
  });
  const top1 = points[done.findIndex(r => r.len === best)];
  if (top1) g += `<path class="stars" d="${points.map(p => `M${f1(p.x)} ${f1(p.y)}h0`).join('')}"/><path class="steps" d="${path}H${f1(x(now))}"/><path class="rings" d="${rings}"/>`
    + text(Math.min(Math.max(top1.x, left + 70), W - right - 70), top1.y - 12, tr`Rekord: ${duration(best).replace(/ \d+ min$/, '')}`, 'middle', 'reflabel');
  if (open) {
    const p = { x: x(now), y: y(now - open.started), tip: tr`${duration(now - open.started)}\ntrwa od ${moment(open.started)}` };
    points.push(p);
    g += `<path class="nowdot" d="${dot(p.x, p.y, 6)}"/>`;
  }
  pickers.set('sky', nearest(points));
  return card(tr('Niebo pomiarów'), tr`Każda kropka to jeden pomiar: im wyżej, tym dłuższy. Rekord padał ${num(records)} ${records === 1 ? tr('raz') : tr('razy')}.`,
    svg('sky', W, H, tr('Wszystkie pomiary według daty i długości'), g) + `<p class="keys">${key('k-dot', tr('pomiar'))}${key('k-line', tr('rekord w danym czasie'))}${open ? key('k-now', tr('trwa teraz')) : ''}</p>`, 'wide');
}

/** Narastająca liczba pomiarów w każdym roku. */
function race(runs, now, more) {
  const W = width(true), H = W < 600 ? 280 : 320, left = 44, right = 48, top = 14, bottom = 26;
  const cur = yearOf(now), by = new Map();
  for (const r of runs) { const y = yearOf(r.started); by.set(y, [...(by.get(y) || []), r.started]); }
  // rok, w którym nic się nie zaczęło (przerwa trwała cały rok), to płaska linia na zerze, a nie brak linii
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
    // pierwszy rok liczy się od pierwszego pomiaru, nie od stycznia
    let d = `M${f1(x(yr === years[0] ? frac(list[0]) : 0))} ${f1(y(0))}`;
    list.forEach((t, i) => { const px = x(frac(t)), py = y(i + 1); d += `H${f1(px)}V${f1(py)}`; points.push({ x: px, y: py, tip: tr`${moment(t).slice(0, 10)}\n${i + 1}. pomiar roku ${yr}` }); });
    d += `H${f1(x(stop))}`;
    if (yr === cur) main = `<path class="line" d="${d}"/><path class="nowdot" d="${dot(x(stop), y(list.length), 4.5)}"/>`; else g += `<path class="ghost" d="${d}"/>`;
    ends.push({ yr, at: y(list.length), y: y(list.length) });
  }
  // podpisy lat na końcach linii, rozsunięte, żeby na siebie nie wchodziły
  ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 14); });
  for (let i = ends.length - 1, lim = H - bottom; i >= 0; i--) { ends[i].y = Math.min(ends[i].y, lim); lim = ends[i].y - 14; }
  g += main + ends.map(e => text(W - right + 10, e.y + 4, e.yr, 'start', e.yr === cur ? 'axis strong' : 'axis')).join('');
  pickers.set('race', nearest(points));
  const then = new Date(now); then.setFullYear(cur - 1);
  const mine = by.get(cur)?.length || 0, before = runs[0].started < yearStart(cur - 1) + 31 * DAY ? by.get(cur - 1).filter(t => t <= then).length : null;
  return card(tr('Wyścig lat'), tr`Liczba pomiarów od początku roku. ${more ? tr('Im wyższa linia, tym lepiej.') : tr('Im bardziej płaska linia, tym lepiej.')}${before != null ? ` ${tr`${cur}: <b class="white">${num(mine)}</b>, rok wcześniej o tej porze: <b class="white">${num(before)}</b>.`}` : ''}`,
    svg('race', W, H, tr('Liczba pomiarów narastająco w kolejnych latach'), g), 'wide');
}

/** Lata jako taśmy: kolor pokazuje długość pomiaru, który wtedy trwał. */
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
    return { x: px, y: (y1 - yr) * row, d, tip: `${duration((r.ended ?? now) - r.started)}\n${moment(r.started)} – ${r.ended == null ? tr('trwa') : moment(r.ended)}` };
  });
  const names = [tr`poniżej ${days ? tr('1 dnia') : '1 h'}`, ...marks.map((m, i) => i < 3 ? `${m / (days ? DAY : HOUR)}–${edge(marks[i + 1])}` : tr`ponad ${edge(m)}`)];
  return card(tr('Taśma czasu'), tr('Każdy rok to jedna taśma, a każdy odcinek to jeden pomiar. Im jaśniejszy, tym dłuższy.'),
    svg('tape', W, H, tr('Pomiary na osi kolejnych lat'), g) + `<p class="keys">${names.map((n, i) => key(`l${i}`, n)).join('')}</p>`, 'wide');
}

/** Kolor pola mapy (0–1) i czytelny kolor napisu na nim. */
function shade(hex, p) {
  const mix = [1, 3, 5].map((i, k) => Math.round(parseInt(hex.slice(i, i + 2), 16) * p + [43, 44, 55][k] * (1 - p)).toString(16).padStart(2, '0')).join('');
  return `fill="#${mix}" data-ink="${inkOn('#' + mix)}"`;
}
/** Siatka pól: rows [{name, cells: [{v, text, tip}|null]}]; intensywność według miejsca wśród wartości albo wprost. */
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
 * Miesiąc ocenia liczba pomiarów, które się w nim skończyły, a nie te, które się zaczęły: jedna przerwa na cały miesiąc to zero.
 * Domyślnie im mniej, tym lepiej; przy ustawieniu „Im więcej, tym lepiej” (more) odwrotnie.
 * Kolor zależy od tempa, a nie od samej liczby, żeby niepełny miesiąc nie był oceniany inaczej niż pełny.
 */
function months(runs, now, color, more) {
  const y0 = yearOf(runs[0].started), y1 = yearOf(now), rows = [];
  for (let y = y1; y >= y0; y--) rows.push({ name: y, cells: MONTHS.map((_, m) => {
    const a = new Date(y, m, 1).getTime(), b = new Date(y, m + 1, 1).getTime();
    if (a > now || b <= runs[0].started) return null;
    const inside = runs.filter(r => r.started < b && (r.ended ?? now) >= a), ends = inside.filter(r => r.ended != null && r.ended < b).length;
    const covered = inside.reduce((s, r) => s + Math.min(r.ended ?? now, b) - Math.max(r.started, a), 0);
    // miesiąc bez pomiarów to brak danych, a nie sukces; w bieżącym wystarczy, że pomiar właśnie trwa
    if (!more && !ends && covered < DAY && !(b > now && inside.some(r => r.ended == null))) return null;
    const days = Math.max(DAY, Math.min(b, now) - Math.max(a, runs[0].started));
    const v = more ? ends / days : ends ? covered / ends : Number.MAX_SAFE_INTEGER;
    const best = inside.length ? tr`\nnajdłuższy w tym czasie: ${duration(Math.max(...inside.map(r => (r.ended ?? now) - r.started)))}` : '';
    return { v, text: num(ends), tip: `${y}/${String(m + 1).padStart(2, '0')}\n${ends ? tr`zakończone: ${measures(ends)}` : tr('żaden pomiar się nie skończył')}${best}` };
  }) });
  return card(tr('Mapa miesięcy'), more ? tr('Ile pomiarów skończyło się w miesiącu. Im więcej, tym lepiej i tym mocniejszy kolor.') : tr('Ile pomiarów skończyło się w miesiącu. Im mniej, tym lepiej i tym mocniejszy kolor.'), grid(tr('Liczba zakończonych pomiarów w kolejnych miesiącach'), MONTHS, rows, color, { rank: true, every: width(true) < 600 ? 2 : 1 }), 'wide');
}

function week(done, color) {
  const n = Array.from({ length: 7 }, () => Array(24).fill(0));
  for (const r of done) { const d = new Date(r.ended); n[(d.getDay() + 6) % 7][d.getHours()]++; }
  const hh = h => String(h).padStart(2, '0') + ':00';
  let best = [0, 0];
  n.forEach((r, d) => r.forEach((v, h) => { if (v > n[best[0]][best[1]]) best = [d, h]; }));
  return card(tr('Tydzień w pigułce'), tr`Kiedy pomiary się kończą. Najczęściej: <b class="white">${DAYS_LONG[best[0]]}, ${hh(best[1])}–${hh((best[1] + 1) % 24)}</b>.`,
    grid(tr('Koniec pomiaru według dnia tygodnia i godziny'), Array.from({ length: 24 }, (_, h) => String(h)), n.map((r, d) => ({ name: DAYS[d], cells: r.map((v, h) => ({ v, tip: `${DAYS_LONG[d]}, ${hh(h)}–${hh((h + 1) % 24)}\n${measures(v)}` })) })), color, { every: width(true) < 600 ? 3 : 1, cell: 26 }), 'wide');
}

function spread(lens) {
  const s = [...lens].sort((a, b) => a - b), n = s.length;
  let edges = LADDER.filter(v => s.filter(l => l < v).length > n * .02 && v <= s[n - 1]);
  while (edges.length > 11) edges = edges.filter((_, i) => i === 0 || i % 2 === 0);
  const b = [0, ...edges], count = b.map((v, i) => s.filter(l => l >= v && l < (b[i + 1] ?? Infinity)).length);
  const short = v => edge(v).replace(/ (dzień|dni|days?)/, ' d').replace(' min', 'm').replace(' h', 'h').replace(' d', 'd');
  const name = i => i === 0 ? (b[1] ? tr`poniżej ${edge(b[1])}` : tr('wszystkie')) : b[i + 1] ? tr`od ${edge(b[i])} do ${edge(b[i + 1])}` : tr`co najmniej ${edge(b[i])}`;
  return card(tr('Jak długie bywają'), `${tr`Połowa pomiarów trwa dłużej niż <b class="white">${duration(s[Math.floor(n / 2)])}`}</b>`,
    chart(b.map((v, i) => ({ label: i === 0 && b[1] ? '<' + short(b[1]) : short(v) + '+', value: count[i], tip: `${name(i)}\n${measures(count[i])} (${num(count[i] / n * 100, 1)}%)` })), { width: width(), title: tr('Rozkład długości pomiarów') }));
}

/** Jaka część pomiarów dotrwała do danej długości. */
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
  let note = tr('Jaka część pomiarów dotrwała do danej długości');
  if (open && cur >= lo) {
    const here = alive(cur), more = alive(cur + DAY), end = x(cur) > W - 80;
    g += line(x(cur), top - 4, x(cur), y(0), 'ref') + `<path class="nowdot" d="${dot(x(cur), y(here / n), 5)}"/>` + text(x(cur) + (end ? -8 : 8), top + 4, tr('teraz'), end ? 'end' : 'start', 'reflabel');
    note = here ? tr`Do obecnej długości dotrwało <b class="white">${num(here / n * 100, 1)}%</b> pomiarów, a <b class="white">${num(more / here * 100, 0)}%</b> z nich przetrwało kolejną dobę` : tr('Tak daleko nie dotrwał jeszcze żaden pomiar');
  }
  pickers.set('odds', px => {
    if (px < left || px > W - right) return null;
    const v = lo * (hi / lo) ** ((px - left) / (W - left - right)), a = alive(v);
    return { x: px, y: y(a / n), d: dot(px, y(a / n), 5), tip: tr`co najmniej ${duration(v).replace(/ \d+ s$/, '')}\n${num(a / n * 100, 1)}% (${measures(a)})` };
  });
  return card(tr('Ile dotrwało'), note, svg('odds', W, H, tr('Odsetek pomiarów, które dotrwały do danej długości'), g));
}

/** Opis roku bez nowych pomiarów, w który wszedł pomiar z poprzedniego roku. */
export const carried = (r, year) => r.ended == null ? tr`trwa od ${moment(r.started).slice(0, 10)}`
  : yearOf(r.ended) > year ? tr`cały rok w pomiarze od ${moment(r.started).slice(0, 10)}` : tr`trwał ${moment(r.started).slice(0, 10)} – ${moment(r.ended).slice(0, 10)}`;

// Krótkie liczniki (prawie wszystko poniżej doby) mają drobniejsze progi.
const BANDS = [24, 48, 72, 100, 168], SHORT_BANDS = [1, 3, 6, 12, 24];
// Od przygaszonego fioletu do jasnej zieleni: im dłuższy pomiar, tym jaśniejszy odcień.
export const BAND_COLORS = ['#4b4668', '#6d5fa8', '#4a86c5', '#45b3a4', '#93d6a0', '#eae3a0'];

/**
 * Paski 100%, jeden na wiersz: rows [{name, strong, counts, empty: {text, tip}}], names i colors dla kolejnych części.
 * Wiersz bez danych pokazuje opis z empty zamiast pustego paska.
 */
export function stacked(rows, names, colors, title, { wide = true, left = 44, head = tr('Okres'), total = tr('Razem') } = {}) {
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
        + `<rect class="cellhit" ${at} data-tip="${esc(tr`${r.long || r.name}, ${names[i]}\n${label} (${num(c)} z ${num(all)})`)}"/>`;
      x += w;
    });
  });
  for (const p of [0, .5, 1]) g += text(left + (W - left) * p, H - 4, `${p * 100}%`, p === 0 ? 'start' : p === 1 ? 'end' : 'middle');
  return `<p class="keys bandkeys">${names.map((n, i) => `<span><i style="background:${colors[i]}"></i> ${n}</span>`).join('')}</p>` + svg('', W, H, title, g)
    + table([head, total, ...names], rows.map(r => { const all = r.counts.reduce((a, b) => a + b, 0); return [r.name, num(all), ...r.counts.map(c => all ? share(c / all) : '–')]; }));
}

/** Jeden pasek na rok: jaka część pomiarów wpadła w każdy przedział długości. */
function bands(done, runs, now) {
  const lens = done.map(r => r.len).sort((a, b) => a - b), marks = lens[Math.floor(lens.length * .95)] >= DAY ? BANDS : SHORT_BANDS;
  const names = marks.map((m, i) => i ? `${marks[i - 1]}–${m} h` : tr`poniżej ${m} h`).concat(tr`od ${marks.at(-1)} h`);
  const rows = L.runsByYear(runs, now).map(({ year, carry }) => {
    const counts = Array(marks.length + 1).fill(0), last = runs.at(-1);
    for (const r of done) if (yearOf(r.started) === year) counts[marks.filter(m => r.len >= m * HOUR).length]++;
    // rok bez zakończonego pomiaru: opis tego, co wtedy trwało
    const r = carry || (last.ended == null && yearOf(last.started) === year ? last : null);
    return { name: year, strong: year === yearOf(now), counts, empty: r ? { text: carried(r, year), tip: `${moment(r.started)} – ${r.ended == null ? tr('trwa') : moment(r.ended)}\n${duration((r.ended ?? now) - r.started)}` } : { text: tr('brak pomiarów') } };
  });
  return card(tr('Jak zmienia się długość'), tr('Udział krótkich i długich pomiarów w każdym roku. Pomiar należy do roku, w którym się zaczął.'),
    stacked(rows, names, BAND_COLORS, tr('Udział przedziałów długości w kolejnych latach'), { head: tr('Rok'), total: tr('Pomiary') }), 'wide');
}

/** Wykresy pojawiają się od dziesiątego zakończonego pomiaru: { big, small, week }. */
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
