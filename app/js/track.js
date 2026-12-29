// Złe nawyki (zdarzenia z godziną) i liczniki przerwy (długie pomiary start/stop).
import { state, push, pushOnline, habit } from './store.js';
import * as L from './logic.js';
import { $, esc, num, plural, amount, date, longDate, DAYS, DAYS_LONG, MONTHS, icon, bar, chart, toast, sheet, closeSheet, duration, moment, time, since, until } from './ui.js';
import { dateField, toMs } from './dates.js';
import { today, attempt, sheetHead, openHabit } from './app.js';
import { kpi, card, width, table, heatmap } from './stats.js';
import { runCharts, carried } from './runcharts.js';
import { habitCharts } from './habitcharts.js';
import { yearCharts } from './yearcharts.js';
import { tr } from './i18n.js';

const dayOf = ms => L.todayNumber(state.prefs.day_start, new Date(ms));
const place = i => tr`${i.rank}. miejsce z ${i.count}`;
const measures = n => `${num(n)} ${plural(n, 'pomiar', 'pomiary', 'pomiarów')}`;
const times = (h, v) => h.unit ? amount(h, v) : num(v) + '×';

/** Granice okresów kończących się dziś: dzień, tydzień, miesiąc, rok i ich poprzednicy. */
function periods(t) {
  const y = L.yearOf(t), m = L.monthOf(t), mon = L.monday(t);
  return {
    day: [t, t], prevDay: [t - 1, t - 1], week: [mon, t], prevWeek: [mon - 7, mon - 1],
    month: [L.firstOfMonth(y, m), t], prevMonth: [L.firstOfMonth(y, m - 1), L.firstOfMonth(y, m) - 1],
    year: [L.firstOfMonth(y, 0), t], prevYear: [L.firstOfMonth(y - 1, 0), L.firstOfMonth(y, 0) - 1],
  };
}

// ---------- kafelki ----------

/** Zawartość kafelka: [przycisk, wiersze, pasek]. */
export function trackTile(h, n) {
  return h.type === 'bad' ? badTile(h, n) : runTile(h);
}
const recordBar = (label, value, p) => `<div class="goal"><span><small>${label}</small><small>${value}</small></span>${bar(p)}</div>`;

function badTile(h, n) {
  const t = today(), last = h.events.at(-1), p = periods(n), i = L.runInfo(L.gaps(h), Date.now());
  const btn = `<button class="pill" data-act="${n === t ? 'event-now' : 'event-form'}" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: dodaj`}">+${num(h.step)}</button>`;
  if (n !== t) return [btn, [tr`Tego dnia: ${esc(times(h, L.eventSum(h, n, n)))}`], ''];
  return [btn, [
    last ? `<b class="big">${since(last.at)}</b>` : tr('Jeszcze bez wpisów'),
    tr`Dziś ${num(L.eventSum(h, t, t))} · tydzień ${num(L.eventSum(h, ...p.week))}`,
  ], i.done.length ? recordBar(tr('Rekord przerwy'), duration(i.record), i.cur / i.record) : ''];
}

function runTile(h) {
  const i = L.runInfo(h.runs, Date.now()), last = h.runs.at(-1);
  const btn = i.open ? `<button class="tick on" data-act="run-stop" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: zakończ pomiar`}">${icon('stop')}</button>`
    : `<button class="tick play" data-act="run-start" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: zacznij pomiar`}">${icon('play')}</button>`;
  if (!i.open) return [btn, [last ? tr`Ostatnio: ${duration(last.ended - last.started)}` : tr('Kliknij, żeby zacząć')], i.record ? recordBar(tr('Rekord'), duration(i.record), 0) : ''];
  const lines = [`<b class="big">${since(i.open.started)}</b>`];
  if (i.done.length) lines.push(place(i));
  if (!i.done.length) return [btn, [...lines, tr('Pierwszy pomiar')], ''];
  return [btn, lines, i.recordAt > Date.now() ? recordBar(tr('Do rekordu'), until(i.recordAt), i.cur / i.record) : recordBar(tr('Nowy rekord'), tr`poprzedni ${duration(i.record)}`, 1)];
}

// ---------- okna ----------

/** Szczegóły w danym dniu; wołane po kliknięciu kafelka. */
export function trackSheet(h, n) {
  if (h.type === 'bad') {
    const list = h.events.filter(e => e.day === n).reverse(), last = h.events.at(-1);
    sheet(`${sheetHead(`${esc(h.icon)} ${esc(h.name)}`)}
      <p class="muted">${last ? `${tr`Od ostatniego: <b class="white">${since(last.at)}`}</b>` : tr('Jeszcze bez wpisów')}</p>
      ${n === today() ? `<button class="btn primary wide" data-act="event-now" data-h="${h.id}" data-reopen="1">${tr`Dodaj teraz (+${num(h.step)})`}</button>` : ''}
      <h3>${esc(longDate(n))}: ${esc(times(h, L.eventSum(h, n, n)))}</h3>${eventList(h, list, true)}
      <div class="actions"><button class="btn" data-act="event-form" data-h="${h.id}">${tr('Inna godzina lub ilość')}</button>
      <a class="btn" href="#statystyki/${h.id}" data-act="close">${tr('Statystyki')}</a><button class="btn" data-act="edit" data-h="${h.id}">${tr('Edytuj')}</button></div>`, 'small');
    return;
  }
  const i = L.runInfo(h.runs, Date.now());
  sheet(`${sheetHead(`${esc(h.icon)} ${esc(h.name)}`)}${runSummary(i)}
    ${i.open ? `<button class="btn primary wide" data-act="run-stop" data-h="${h.id}">${tr`${icon('stop')} Zakończ pomiar`}</button>`
      : `<button class="btn primary wide" data-act="run-start" data-h="${h.id}">${tr`${icon('play')} Zacznij teraz`}</button>`}
    <div class="actions"><button class="btn" data-act="run-form" data-h="${h.id}" ${i.open ? `data-s="${i.open.started}"` : ''}>${i.open ? tr('Popraw początek') : tr('Zaczęło się wcześniej')}</button>
    <a class="btn" href="#statystyki/${h.id}" data-act="close">${tr('Statystyki')}</a><button class="btn" data-act="edit" data-h="${h.id}">${tr('Edytuj')}</button></div>`, 'small');
}

function runSummary(i) {
  if (!i.count) return tr('<p class="muted">Kliknij start, a licznik poleci. Każdy start i stop trafi do statystyk.</p>');
  if (!i.open) return `<p class="muted">${tr`Nic teraz nie trwa. Rekord: ${duration(i.record)}.`}</p>`;
  return `<p class="huge">${since(i.open.started)}</p><p class="muted">${tr`Od ${moment(i.open.started)}`}</p>
    ${i.done.length ? `<div class="facts"><span>${tr`Teraz: <b>${place(i)}</b></span><span>Rekord: <b>${duration(i.record)}</b></span>
      <span>${i.recordAt > Date.now() ? `${tr`Do rekordu: <b>${until(i.recordAt)}`}</b>` : tr('<b>To nowy rekord</b>')}</span>
      ${i.nextAt ? `<span>${tr`Do ${i.rank - 1}. miejsca: <b>${until(i.nextAt)}`}</b></span>` : ''}`}</div>` : ''}`;
}

function eventList(h, list, short = false) {
  if (!list.length) return tr('<p class="muted">Bez wpisów.</p>');
  return `<ul class="sessions">${list.map(e => `<li><span>${short ? time(e.at) : moment(e.at)}</span><b>${esc(times(h, e.amount))}</b>
    <button class="round" data-act="event-del" data-h="${h.id}" data-at="${e.at}" ${short ? 'data-reopen="1"' : ''} aria-label="${tr`Usuń wpis z ${moment(e.at)}`}">${icon('close')}</button></li>`).join('')}</ul>`;
}

/** Lista wpisów zwykłego nawyku z ilością lub czasem; short = jeden dzień, w oknie nawyku. */
export function logList(h, rows, short = false) {
  if (!rows.length) return tr('<p class="muted">Bez wpisów.</p>');
  const when = r => {
    const d = short ? '' : date(r.day);
    if (r.at == null) return (d && d + ', ') + tr('bez godziny');
    if (dayOf(r.at) !== r.day) return (d && d + ', ') + tr('dopisane ') + moment(r.at);
    return short ? time(r.at) : moment(r.at);
  };
  const what = r => r.seconds ? tr`timer ${r.seconds < 60 ? r.seconds + ' s' : amount(h, r.amount)}` : amount(h, r.amount);
  return `<ul class="sessions">${rows.map(r => `<li><span>${when(r)}</span><b>${esc(what(r))}</b>${r.at == null ? '' : `
    <button class="round" ${r.seconds ? `data-act="session-del" data-s="${r.at}"` : `data-act="event-del" data-at="${r.at}"`} data-h="${h.id}" ${short ? 'data-reopen="1"' : ''} aria-label="${tr`Usuń wpis z ${moment(r.at)}`}">${icon('close')}</button>`}</li>`).join('')}</ul>
    ${rows.some(r => r.at == null) ? tr('<p class="hint">„Bez godziny” to wpisy sprzed wersji, która zapisuje godzinę.</p>') : ''}`;
}

let selectedDay = null; // dzień, z którego otwarto formularz
export const setTrackDay = n => { selectedDay = n; };

function eventForm(h) {
  const now = Date.now(), t = today(), n = selectedDay ?? t;
  const start = n === t ? now : toMs(date(n) + ' 12:00');
  sheet(`${sheetHead(tr`${esc(h.name)}: nowy wpis`)}<form class="form" data-form="event" data-h="${h.id}">
    <label>${tr`Kiedy${dateField('at', moment(start), { time: true, required: true, min: h.type === 'bad' ? undefined : date(h.start) + ' 00:00', max: moment(now) })}`}</label>
    <label>${tr`Ilość${h.unit ? ` (${esc(h.unit)})` : ''}`}<input name="amount" type="number" inputmode="decimal" min="0.01" max="9999999" step="any" required value="${h.step}"></label>
    <button class="btn primary wide">${tr('Dodaj')}</button></form>`, 'small');
}

function runForm(h, run) {
  const now = Date.now();
  sheet(`${sheetHead(run ? tr('Popraw pomiar') : tr('Dodaj pomiar'))}<form class="form" data-form="run" data-h="${h.id}" ${run ? `data-s="${run.started}"` : ''}>
    <label>${tr`Początek${dateField('start', moment(run?.started ?? now), { time: true, required: true, max: moment(now) })}`}</label>
    <label>${tr`Koniec${dateField('end', run?.ended ? moment(run.ended) : '', { time: true, max: moment(now) })}`}</label>
    <p class="hint">${tr('Pusty koniec oznacza, że pomiar nadal trwa.')}</p><p class="error" role="alert" hidden></p>
    <button class="btn primary wide">${tr('Zapisz')}</button>${run ? `<button type="button" class="btn plain danger" data-act="run-del" data-h="${h.id}" data-s="${run.started}">${tr('Usuń pomiar')}</button>` : ''}</form>`, 'small');
}

function stopForm(h) {
  const i = L.runInfo(h.runs, Date.now()), now = Date.now();
  if (!i.open) return;
  sheet(`${sheetHead(tr('Zakończyć pomiar?'))}<p class="huge">${since(i.open.started)}</p>${i.done.length ? `<p class="muted">${place(i)}</p>` : ''}
    <form class="form" data-form="stop" data-h="${h.id}" data-s="${i.open.started}" data-now="${moment(now)}">
    <label>${tr`Kiedy się skończyło${dateField('end', moment(now), { time: true, required: true, min: moment(i.open.started), max: moment(now) })}`}</label>
    <p class="error" role="alert" hidden></p>
    <button class="btn primary wide" name="go" value="1">${tr('Zakończ i zacznij od nowa')}</button><button class="btn wide" name="go" value="">${tr('Tylko zakończ')}</button></form>`, 'small');
}

/** Pole ma dokładność minuty: niezmienione zostawia pierwotne sekundy. */
const parse = (value, original) => original && value === moment(original) ? original : toMs(value);

export async function trackSubmit(f, v, submitter) {
  const h = habit(f.dataset.h), err = $('.error', f), now = Date.now();
  const fail = m => { err.textContent = m; err.hidden = false; };
  if (f.dataset.form === 'event') {
    let at = Math.min(now, parse(v.at, null));
    while (h.events.some(e => e.at === at)) at++; // dwa wpisy z tej samej minuty
    push(addOp(h, at, L.ds(dayOf(at)), +v.amount));
    closeSheet();
    toast(tr`${h.name}: dodano`, () => push({ t: 'event.delete', h: h.id, at }));
  }
  if (f.dataset.form === 'stop') {
    const started = +f.dataset.s, ended = v.end === f.dataset.now ? now : parse(v.end, null);
    if (ended <= started) return fail(tr('Koniec musi być później niż początek.'));
    const again = !!submitter?.value, before = L.runInfo(h.runs, now);
    push({ t: 'run.stop', h: h.id, started, ended }, ...(again ? [{ t: 'run.start', h: h.id, started: ended }] : []));
    closeSheet();
    const record = before.done.length && ended - started > before.record;
    toast(`${record ? tr('Nowy rekord: ') : tr('Zapisano: ')}${duration(ended - started)}`, () => push(...(again ? [{ t: 'run.delete', h: h.id, started: ended }] : []), { t: 'run.save', h: h.id, old: started, started, ended: null }));
  }
  if (f.dataset.form === 'run') {
    const old = h.runs.find(r => r.started === +f.dataset.s), started = parse(v.start, old?.started), ended = v.end ? parse(v.end, old?.ended) : null;
    if (ended !== null && ended <= started) return fail(tr('Koniec musi być później niż początek.'));
    if (started > now || ended > now) return fail(tr('Data nie może być w przyszłości.'));
    const b = $('button.wide', f);
    b.disabled = true;
    try { await pushOnline({ t: 'run.save', h: h.id, old: old?.started, started, ended }); closeSheet(); toast(tr('Pomiar zapisany')); }
    catch (e) { fail(e.message); }
    b.disabled = false;
  }
}

/** Zły nawyk ma same zdarzenia; w pozostałych wpis zwiększa też sumę dnia. */
const addOp = (h, at, day, v) => h.type === 'bad' ? { t: 'event.add', h: h.id, at, day, amount: v } : { t: 'entry.add', h: h.id, at, day, delta: v };

export const trackActions = {
  'event-now': el => {
    const h = habit(el.dataset.h), at = Date.now(), last = h.events.at(-1);
    push({ t: 'event.add', h: h.id, at, day: L.ds(dayOf(at)), amount: h.step });
    if (el.dataset.reopen) trackSheet(habit(h.id), today());
    toast(tr`${h.name}: dodano o ${time(at)}${last ? tr`, przerwa ${duration(at - last.at)}` : ''}`, () => { push({ t: 'event.delete', h: h.id, at }); if ($('#sheet').open) closeSheet(); });
  },
  'event-form': el => eventForm(habit(el.dataset.h)),
  'event-del': el => {
    const h = habit(el.dataset.h), at = +el.dataset.at, e = h.events.find(x => x.at === at);
    if (!e) return;
    push({ t: 'event.delete', h: h.id, at });
    if (el.dataset.reopen) openHabit(h.id);
    toast(tr('Wpis usunięty'), () => { push(addOp(h, at, L.ds(e.day), e.amount)); if (el.dataset.reopen && $('#sheet').open) openHabit(h.id); });
  },
  'run-start': el => {
    const h = habit(el.dataset.h), started = Date.now();
    if (h.runs.some(r => r.ended == null)) return;
    push({ t: 'run.start', h: h.id, started });
    if ($('#sheet').open) closeSheet();
    toast(tr`${h.name}: licznik ruszył`, () => push({ t: 'run.delete', h: h.id, started }));
  },
  'run-stop': el => stopForm(habit(el.dataset.h)),
  'run-form': el => { const h = habit(el.dataset.h); runForm(h, h.runs.find(r => r.started === +el.dataset.s)); },
  'run-del': async el => {
    const h = habit(el.dataset.h), r = h.runs.find(x => x.started === +el.dataset.s);
    if (r && await attempt(() => pushOnline({ t: 'run.delete', h: h.id, started: r.started }))) {
      closeSheet();
      toast(tr('Pomiar usunięty'), () => push({ t: 'run.save', h: h.id, started: r.started, ended: r.ended }));
    }
  },
};

// ---------- statystyki ----------

/** Karta w ogólnych statystykach. */
export function trackOverview(list, t) {
  const p = periods(t), bad = list.filter(h => h.type === 'bad'), runs = list.filter(h => h.type === 'run'), now = Date.now();
  const link = h => `<a href="#statystyki/${h.id}">${esc(h.icon)} ${esc(h.name)}</a>`;
  const grid = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  return (bad.length ? card(tr('Złe nawyki'), '', grid([tr('Nawyk'), tr('Od ostatniego'), tr('Dziś'), tr('Tydzień'), tr('Miesiąc'), tr('Rok'), tr('Rekord przerwy')],
    bad.map(h => { const i = L.runInfo(L.gaps(h), now); return [link(h), h.events.length ? since(h.events.at(-1).at) : '–', ...['day', 'week', 'month', 'year'].map(k => num(L.eventSum(h, ...p[k]))), h.events.length ? duration(Math.max(i.record, i.cur)) : '–']; })), 'wide') : '')
    + (runs.length ? card(tr('Liczniki przerwy'), '', grid([tr('Nawyk'), tr('Trwa'), tr('Miejsce'), tr('Do rekordu'), tr('Rekord'), tr('Średnia'), tr('Pomiary')],
      runs.map(h => { const i = L.runInfo(h.runs, now); return [link(h), i.open ? since(i.open.started) : '–', i.open ? tr`${i.rank} z ${i.count}` : '–', i.recordAt > now ? until(i.recordAt) : i.recordAt ? tr('nowy rekord') : '–', i.count ? duration(Math.max(i.record, i.cur)) : '–', i.avg == null ? '–' : duration(i.avg), num(i.count)]; })), 'wide') : '');
}

let group = 'd';
export const GROUPS = { d: tr('Dziennie'), w: tr('Tygodniowo'), m: tr('Miesięcznie'), y: tr('Rocznie') };
export const groupButtons = () => `<div class="seg" role="group" aria-label="${tr('Podział')}">${Object.entries(GROUPS).map(([k, n]) => `<button data-act="group" data-g="${k}" aria-pressed="${k === group}">${n}</button>`).join('')}</div>`;
export const setGroup = g => { group = g; };

/** Okresy wykresu: 30 dni, 26 tygodni, 12 miesięcy albo wszystkie lata. */
function columns(t, first) {
  const y = L.yearOf(t), m = L.monthOf(t), out = [];
  if (group === 'd') for (let n = t - 29; n <= t; n++) out.push([n, n, date(n), longDate(n)]);
  if (group === 'w') for (let n = L.monday(t) - 25 * 7; n <= t; n += 7) out.push([n, n + 6, date(n), `${date(n)} – ${date(n + 6)}`]);
  if (group === 'm') for (let i = 11; i >= 0; i--) { const a = L.firstOfMonth(y, m - i); out.push([a, L.firstOfMonth(y, m - i + 1) - 1, MONTHS[L.monthOf(a)], date(a).slice(0, 7)]); }
  if (group === 'y') for (let i = L.yearOf(first); i <= y; i++) out.push([L.firstOfMonth(i, 0), L.firstOfMonth(i + 1, 0) - 1, String(i), String(i)]);
  return out;
}

const hourChart = (list, title) => {
  const hours = Array(24).fill(0);
  for (const [ms, v] of list) hours[new Date(ms).getHours()] += v;
  return chart(hours.map((v, i) => ({ label: String(i), value: v, tip: `${i}:00–${i + 1}:00\n${num(v)}` })), { width: width(), title });
};

export function trackStats(h, t) {
  return h.type === 'bad' ? badStats(h, t) : runStats(h);
}

function badStats(h, t) {
  if (!h.events.length) return tr('<p class="muted">Statystyki pojawią się po pierwszym wpisie.</p>');
  const p = periods(t), S = k => L.eventSum(h, ...p[k]), A = v => esc(times(h, v)), now = Date.now();
  const first = Math.min(h.start, h.events[0].day), days = t - first + 1, total = L.eventSum(h, first, t), i = L.runInfo(L.gaps(h), now);
  const withEvents = new Set(h.events.map(e => e.day)).size;
  const items = columns(t, first).map(([a, b, label, long]) => { const value = L.eventSum(h, a, b); return { label, long, value, tip: `${long}\n${times(h, value)}` }; });
  const wd = DAYS.map((d, k) => {
    let c = 0, s = 0;
    for (const e of h.events) if (L.weekday(e.day) === k) s += e.amount;
    for (let n = first; n <= t; n++) if (L.weekday(n) === k) c++;
    return { label: d, value: c ? s / c : null, tip: `${DAYS_LONG[k]}\n${c ? tr('średnio ') + num(s / c, 1) : tr('brak danych')}` };
  });
  const more = habitCharts(h, t, first);
  return `<div class="kpis">${kpi(tr('Od ostatniego'), since(h.events.at(-1).at), moment(h.events.at(-1).at))}
    ${kpi(tr('Dziś'), A(S('day')), tr`wczoraj: ${num(S('prevDay'))}`)}${kpi(tr('Ten tydzień'), A(S('week')), tr`poprzedni: ${num(S('prevWeek'))}`)}
    ${kpi(tr('Ten miesiąc'), A(S('month')), tr`poprzedni: ${num(S('prevMonth'))}`)}${kpi(tr('Ten rok'), A(S('year')), tr`poprzedni: ${num(S('prevYear'))}`)}
    ${kpi(tr('Średnio'), esc(num(total / days, 1)) + tr(' dziennie'), tr`${num(total / days * 7, 1)} tygodniowo`)}
    ${kpi(tr('Najdłuższa przerwa'), duration(Math.max(i.record, i.cur)), i.cur >= i.record ? tr('trwa teraz') : '')}
    ${kpi(tr('Średnia przerwa'), i.avg == null ? '–' : duration(i.avg), i.avg == null ? tr('po drugim wpisie') : tr`z ${num(i.done.length)} ${plural(i.done.length, 'zakończonej', 'zakończonych', 'zakończonych')}`)}
    ${kpi(tr('Dni bez'), num(days - withEvents), tr`z ${num(days)} ${plural(days, 'dnia', 'dni', 'dni')}`)}</div>
  <div class="cols">${card(GROUPS[group], '', chart(items, { width: width(true), title: GROUPS[group] }) + table([tr('Okres'), tr('Ilość')], items.map(x => [x.long, A(x.value)])), 'wide')}
    ${more.top}
    ${card(tr('Dni tygodnia'), tr('Średnia ilość'), chart(wd, { width: width(), title: tr('Dni tygodnia') }))}
    ${card(tr('Pory dnia'), tr('Ilość według godziny'), hourChart(h.events.map(e => [e.at, e.amount]), tr('Pory dnia')))}
    ${more.more}${yearCharts(h, t)}
    <section class="card wide heat">${heatmap(null, t, h)}</section>
    <section class="card wide"><div class="cardhead"><h2>${tr('Wpisy')}</h2><button class="btn" data-act="event-form" data-h="${h.id}">${tr('Dodaj wpis')}</button></div>${eventList(h, h.events.slice(-100).reverse())}</section></div>`;
}

function runStats(h) {
  const now = Date.now(), i = L.runInfo(h.runs, now);
  const add = `<button class="btn" data-act="run-form" data-h="${h.id}">${tr('Dodaj dawny pomiar')}</button>`;
  if (!i.count) return `<p class="muted">${tr('Statystyki pojawią się po pierwszym pomiarze.')}</p><div class="actions">${add}</div>`;
  const years = L.runsByYear(h.runs, now), last = h.runs.slice(-40);
  const biggest = Math.max(i.record, i.cur), unit = biggest >= 2 * 86400000 ? [86400000, tr('dni')] : [3600000, 'h'];
  const items = last.map(r => { const len = (r.ended ?? now) - r.started; return { label: moment(r.started).slice(0, 10), value: len / unit[0], tip: `${moment(r.started)}\n${duration(len)}${r.ended == null ? tr('\ntrwa') : ''}` }; });
  const ranked = [...i.done, ...(i.open ? [{ ...i.open, len: i.cur, now: true }] : [])].sort((a, b) => b.len - a.len || (a.now ? 1 : -1));
  const row = (r, k) => `<li ${r.now ? 'class="now"' : ''}><em>${k + 1}.</em><b>${r.now ? since(r.started) : duration(r.len)}</b><span>${r.now ? tr('trwa od ') : ''}${moment(r.started)}</span>
    <button class="round" data-act="run-form" data-h="${h.id}" data-s="${r.started}" aria-label="${tr`Popraw pomiar z ${moment(r.started)}`}">${icon('edit')}</button></li>`;
  const top = ranked.slice(0, 10), at = ranked.findIndex(r => r.now), more = runCharts(h, now);
  return `<div class="kpis">${i.open ? kpi(tr('Trwa teraz'), since(i.open.started), tr`od ${moment(i.open.started)}`) + kpi(tr('Miejsce w rankingu'), tr`${i.rank}.`, tr`z ${i.count}${i.nextAt ? tr`, do ${i.rank - 1}. miejsca ${until(i.nextAt)}` : ''}`)
      + kpi(tr('Do rekordu'), i.recordAt > now ? until(i.recordAt) : i.done.length ? tr('Nowy rekord') : '–', i.done.length ? tr`rekord: ${duration(i.record)}` : tr('to pierwszy pomiar'))
    : kpi(tr('Teraz'), tr('Nic nie trwa'), '') + kpi(tr('Rekord'), duration(i.record), moment(i.done[0].started))}
    ${kpi(tr('Średni pomiar'), i.avg == null ? '–' : duration(i.avg), tr('z zakończonych'))}${kpi(tr('Pomiary'), num(i.count), years.map(y => `${y.year}: ${y.count}`).slice(0, 3).join(', '))}</div>
  <div class="cols">
    ${more.big}
    ${card(tr('Rok po roku'), tr('Pomiar należy do roku, w którym się zaczął, a jego czas dzieli się między lata'), `<div class="scroll"><table><thead><tr><th>${tr('Rok')}</th><th>${tr('Pomiary')}</th><th>${tr('Średnia')}</th><th>${tr('Najdłuższy')}</th><th>${tr('Łącznie')}</th></tr></thead><tbody>${years.map(y => `<tr><td>${y.year}</td><td>${num(y.count)}</td>${[y.avg, y.best].map(v => `<td>${y.count ? duration(v) : '–'}</td>`).join('')}<td>${y.total ? duration(y.total) : '–'}</td></tr>${y.count || !y.carry ? '' : `<tr class="note"><td colspan="5">${carried(y.carry, y.year)}</td></tr>`}`).join('')}</tbody></table></div>`, 'wide')}
    ${card(tr('Długość pomiarów'), tr`Ostatnie ${measures(last.length)}, w ${unit[1] === 'h' ? tr('godzinach') : tr('dniach')}`, chart(items, { width: width(), title: tr('Długość pomiarów'), ref: i.avg == null ? undefined : { value: i.avg / unit[0], name: tr('średnia') } }))}
    ${card(tr('O której się kończą'), tr('Liczba pomiarów według godziny końca'), i.done.length ? hourChart(i.done.map(r => [r.ended, 1]), tr('Godzina końca')) : tr('<p class="muted">Jeszcze żaden się nie skończył.</p>'))}
    ${more.small}${more.week}
    ${card(tr('Ranking'), '', `<ol class="sessions runs ranked">${top.map(row).join('')}${at > 9 ? row(ranked[at], at) : ''}</ol>`)}
    <section class="card ${h.runs.length > 6 ? 'fill' : ''}"><div class="cardhead"><h2>${tr('Historia')}</h2>${add}</div><ul class="sessions runs">${h.runs.slice(-100).reverse().map(r => `<li ${r.ended == null ? 'class="now"' : ''}><b>${r.ended == null ? since(r.started) : duration(r.ended - r.started)}</b><span>${moment(r.started)} – ${r.ended == null ? tr('trwa') : moment(r.ended)}</span>
      <button class="round" data-act="run-form" data-h="${h.id}" data-s="${r.started}" aria-label="${tr`Popraw pomiar z ${moment(r.started)}`}">${icon('edit')}</button></li>`).join('')}</ul></section></div>`;
}
