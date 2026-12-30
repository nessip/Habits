// Shared building blocks: formatting, icons, DOM, charts.
import { ds, weekday } from './logic.js';
import { tr, forms, LANG, LOCALE } from './i18n.js';
import { technical } from './design.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

// ---------- numbers and dates ----------

export const num = (v, digits = 2) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits }).format(v);
export const pct = v => v == null ? '–' : Math.round(v * 100) + '%';
/** plural(3, 'day', 'days'); pl.js holds the three Polish forms under 'day/days'. */
export const plural = (n, one, many) => forms(one, many)[n === 1 ? 0 : LANG === 'pl' && n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 1 : 2];
/** Units of a streak; keys as in streaks() in logic.js. */
export const PERIODS = { d: ['day', 'days'], w: ['week', 'weeks'], m: ['month', 'months'] };

export function minutes(v) {
  v = Math.floor(v + 0.01);
  if (v < 60) return v + ' min';
  return num(Math.floor(v / 60)) + ' h' + (v % 60 ? ' ' + v % 60 + ' min' : '');
}
export const amount = (h, v) => h.type === 'time' ? minutes(v) : num(v) + (h.unit ? ' ' + h.unit : '');
export const clock = sec => {
  const s = Math.max(0, Math.floor(sec)), hh = Math.floor(s / 3600);
  return (hh ? hh + ':' : '') + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
};
/** Duration: 3 days 21 h 13 min; below an hour also seconds. */
export function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  if (d) return `${num(d)} ${plural(d, 'day', 'days')} ${h} h ${m} min`;
  return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`;
}
/** Elements refreshed every second by tickDurations(). */
export const since = ms => `<span data-since="${ms}">${duration(Date.now() - ms)}</span>`;
export const until = ms => `<span data-until="${ms}">${duration(ms - Date.now())}</span>`;
export function tickDurations() {
  const now = Date.now();
  document.querySelectorAll('[data-since],[data-until]').forEach(el => {
    const t = duration(el.dataset.since ? now - el.dataset.since : el.dataset.until - now);
    if (el.textContent !== t) el.textContent = t;
  });
}
// The only date format in the app: yyyy/mm/dd hh:mm. n = day number, ms = a moment in the time of the device.
export const date = n => ds(n).replaceAll('-', '/');
export const moment = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16).replaceAll('-', '/').replace('T', ' ');
export const time = ms => moment(ms).slice(11);
export const longDate = n => `${DAYS_LONG[weekday(n)]}, ${date(n)}`;
export const DAYS = [tr('Mo'), tr('Tu'), tr('We'), tr('Th'), tr('Fr'), tr('Sa'), tr('Su')];
export const DAYS_LONG = [tr('Monday'), tr('Tuesday'), tr('Wednesday'), tr('Thursday'), tr('Friday'), tr('Saturday'), tr('Sunday')];
export const MONTHS = [tr('Jan'), tr('Feb'), tr('Mar'), tr('Apr'), tr('May'), tr('Jun'), tr('Jul'), tr('Aug'), tr('Sep'), tr('Oct'), tr('Nov'), tr('Dec')];
export const MONTHS_LONG = [tr('January'), tr('February'), tr('March'), tr('April'), tr('May'), tr('June'), tr('July'), tr('August'), tr('September'), tr('October'), tr('November'), tr('December')];

// ---------- icons ----------

const PATHS = {
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  today: '<circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.8L16 9.8"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  stats: '<path d="M5 20v-7M12 20V4M19 20v-11"/>',
  settings: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M8.5 3v4M15.5 3v4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  left: '<path d="m15 5-7 7 7 7"/>', right: '<path d="m9 5 7 7-7 7"/>', down: '<path d="m6 9 6 6 6-6"/>', up: '<path d="m6 15 6-6 6 6"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>', stop: '<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor"/>',
  gear: '<path d="M10.2 5.2L10.3 2.5L13.7 2.5L13.8 5.2L15.5 5.9L17.5 4.1L19.9 6.5L18.1 8.5L18.8 10.2L21.5 10.3L21.5 13.7L18.8 13.8L18.1 15.5L19.9 17.5L17.5 19.9L15.5 18.1L13.8 18.8L13.7 21.5L10.3 21.5L10.2 18.8L8.5 18.1L6.5 19.9L4.1 17.5L5.9 15.5L5.2 13.8L2.5 13.7L2.5 10.3L5.2 10.2L5.9 8.5L4.1 6.5L6.5 4.1L8.5 5.9z"/><circle cx="12" cy="12" r="2.8"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  offline: '<path d="M3 3l18 18M5 12.5a10 10 0 0 1 4-2.4M2 9a15 15 0 0 1 4.5-2.8M12 5c3.8 0 7.3 1.4 10 4M15.5 10.7c1.3.4 2.5 1 3.5 1.800M9 16a4.5 4.5 0 0 1 6 0M12 20h.01"/>',
};
export const icon = name => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;

export function ring(p, size, width, inner = '', attrs = '') {
  const r = (size - width) / 2, c = 2 * Math.PI * r;
  return `<span class="ring" style="--p:${Math.min(1, p || 0).toFixed(3)};width:${size}px;height:${size}px" ${attrs}><svg viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle class="track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${width}"/>
    <circle class="val" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${width}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - Math.min(1, p))).toFixed(2)}" ${p > 0 ? '' : 'opacity="0"'}/>
  </svg>${inner}</span>`;
}
/** Progress bar; mark (0–1) puts a line on it, e.g. where the goal is. */
export const bar = (p, mark = 0) => `<span class="bar"><i style="width:${(Math.min(1, p) * 100).toFixed(1)}%"></i>${mark ? `<em style="left:${(mark * 100).toFixed(1)}%"></em>` : ''}</span>`;

/** A black or white symbol on a colored background, depending on its brightness. */
export function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b > .3 ? '#000' : '#fff';
}

// ---------- DOM ----------

/** Replaces the content but keeps the existing elements (animations, focus and scrolling survive). */
export function morph(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  sync(el, t.content);
}
function sync(a, b) {
  const olds = [...a.childNodes], news = [...b.childNodes];
  news.forEach((n, i) => {
    const o = olds[i];
    if (!o) return a.appendChild(n);
    if (o.nodeName !== n.nodeName || o.dataset?.key !== n.dataset?.key) return a.replaceChild(n, o);
    if (o.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return; }
    for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
    for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
    sync(o, n);
  });
  olds.slice(news.length).forEach(o => o.remove());
}

let toastTimer;
const toastEl = $('#toast');
/** An open sheet blocks everything outside it, so a message with "Undo" has to be placed inside. */
export function placeToast() {
  const host = $('#sheet').open ? $('#sheet') : document.body;
  if (toastEl.parentNode !== host) host.append(toastEl);
  if (!toastEl.hidden) try { toastEl.showPopover?.(); } catch { /* already open */ }
}
export function toast(text, undo) {
  const t = toastEl;
  t.innerHTML = `<span>${esc(text)}</span>${undo ? tr('<button type="button">Undo</button>') : ''}`;
  if (undo) t.querySelector('button').onclick = () => { t.hidden = true; undo(); };
  t.hidden = false;
  placeToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; try { t.hidePopover?.(); } catch { /* closed */ } }, undo ? 7000 : 4000);
}

export function sheet(html, cls = '') {
  const d = $('#sheet');
  d.className = cls;
  d.innerHTML = html;
  if (!d.open) d.showModal();
  placeToast();
  d.scrollTop = 0;
  return d;
}
export const closeSheet = () => $('#sheet').close();

// ---------- charts (SVG) ----------

let hatches = 0;
function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 8, 10].map(m => m * p).find(m => m >= v - 1e-9);
}

/**
 * items: [{label, value|null, tip}]
 * opts: {type: 'bar'|'line', max, fmt, ref: {value, name}, second: [numbers] (dashed line), secondName, width}
 */
export function chart(items, { type = 'bar', max, fmt = v => num(v), ref, second, width = 600, title = '', labels }) {
  const H = 210, top = 20, bottom = 24;
  const top1 = max ?? niceMax(Math.max(ref?.value || 0, ...items.map(i => i.value || 0), ...(second || [])));
  const ticks = [0, top1 / 2, top1];
  const left = Math.max(...ticks.map(t => fmt(t).length)) * 7.4 + 12, right = ref ? ref.name.length * 7 + 14 : 10;
  const W = Math.max(260, width), iw = W - left - right, ih = H - top - bottom;
  const slot = iw / items.length, x = i => left + slot * (i + .5), y = v => top + ih * (1 - Math.min(v, top1) / top1);
  let g = ticks.map(t => `<line class="grid" x1="${left}" x2="${W - right}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`).join('');
  const every = Math.ceil(Math.max(...items.map(i => i.label.length)) * (technical ? 9.6 : 7.2) / slot) || 1;
  // labels counted from the end, so that the newest period always has one
  items.forEach((it, i) => { if (it.label && (labels === 'all' || (items.length - 1 - i) % every === 0)) g += `<text class="axis" x="${technical ? Math.min(x(i), W - it.label.length * 3.7) : x(i)}" y="${H - 6}" text-anchor="middle">${esc(it.label)}</text>`; });

  if (type === 'bar') {
    const w = Math.min(24, Math.max(2, slot - Math.max(2, slot * .3)));
    items.forEach((it, i) => {
      if (!it.value) return;
      const y0 = y(0), y1 = Math.min(y(it.value), y0 - 2), r = technical ? 0 : Math.min(4, w / 2, y0 - y1);
      g += `<path class="mark m${i}" d="M${x(i) - w / 2} ${y0}V${y1 + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y0}z"/>`;
    });
  } else {
    let d = '', pen = false;
    items.forEach((it, i) => { if (it.value == null) { pen = false; return; } d += pen && technical ? `H${(x(i) - slot / 2).toFixed(1)}V${y(it.value).toFixed(1)}H${x(i).toFixed(1)}` : `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(it.value).toFixed(1)}`; pen = true; });
    if (second) g += `<path class="ref" d="M${second.map((v, i) => x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('L')}"/>`;
    g += `<path class="line" d="${d}"/>`;
    const last = items.findLastIndex(i => i.value != null);
    items.forEach((it, i) => { if (it.value != null) g += `<circle class="dot m${i} ${i === last || items.length < 3 ? 'on' : ''}" cx="${x(i)}" cy="${y(it.value)}" r="4.5"/>`; });
  }
  if (ref) g += `<line class="ref" x1="${left}" x2="${W - right}" y1="${y(ref.value)}" y2="${y(ref.value)}"/><text class="reflabel" x="${W - right + 7}" y="${y(ref.value) + 4}">${esc(ref.name)}</text>`;
  g += items.map((it, i) => `<rect class="hit" x="${left + slot * i}" y="${top}" width="${slot}" height="${ih + bottom}" data-tip="${esc(it.tip)}"/>`).join('');
  const id = 'hatch' + hatches++; // a pattern takes the color from the chart it is in, so every chart needs its own
  const hatch = technical ? `<defs><pattern id="${id}" class="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6"/><path d="M0 0V6"/></pattern></defs>` : '';
  return `<svg class="chart" ${hatch && `style="--fill:url(#${id})"`} viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${hatch}${g}</svg>`;
}

/** Charts with dense points: data-near="key" on the svg, and here a function (x, y) → {x, y, d, tip} | null. */
export const pickers = new Map();

export function initTooltip() {
  const tip = $('#tip');
  const near = e => {
    const svg = e.target.closest?.('svg[data-near]');
    document.querySelectorAll('.chart .near[d]:not([d=""])').forEach(n => { if (n.parentNode !== svg) n.setAttribute('d', ''); });
    if (!svg) return false;
    const r = svg.getBoundingClientRect(), k = svg.viewBox.baseVal.width / r.width;
    const hit = pickers.get(svg.dataset.near)?.((e.clientX - r.left) * k, (e.clientY - r.top) * k);
    svg.querySelector('.near').setAttribute('d', hit?.d || '');
    tip.hidden = !hit;
    if (!hit) return true;
    tip.textContent = hit.tip;
    const b = tip.getBoundingClientRect(), x = r.left + hit.x / k, y = r.top + hit.y / k;
    tip.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, x - b.width / 2)) + 'px';
    tip.style.top = (y - b.height - 14 < 8 ? y + 18 : y - b.height - 14) + 'px';
    return true;
  };
  const show = e => {
    if (near(e)) return;
    const el = e.target.closest?.('[data-tip]');
    document.querySelectorAll('.chart .hot').forEach(m => m.classList.remove('hot'));
    if (el?.classList.contains('hit')) {
      const svg = el.closest('svg');
      svg.querySelector('.m' + [...svg.querySelectorAll('.hit')].indexOf(el))?.classList.add('hot');
    }
    if (!el) { tip.hidden = true; return; }
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    const r = el.getBoundingClientRect(), b = tip.getBoundingClientRect();
    const above = r.top - b.height - 8, tall = r.height > 60;
    tip.style.left = Math.max(8, Math.min(innerWidth - b.width - 8, r.left + r.width / 2 - b.width / 2)) + 'px';
    tip.style.top = (tall ? Math.max(8, r.top - b.height + 12) : above < 8 ? r.bottom + 8 : above) + 'px';
  };
  document.addEventListener('pointerover', show);
  document.addEventListener('pointerdown', show);
  document.addEventListener('pointermove', near);
  document.addEventListener('scroll', () => { tip.hidden = true; }, { capture: true, passive: true });
}
