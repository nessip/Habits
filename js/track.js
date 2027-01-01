// Bad habits and counts (timed events) and long timers (long start/stop runs).
import { state, push, pushOnline, habit } from './store.js';
import * as L from './logic.js';
import { $, esc, num, plural, amount, date, longDate, DAYS, DAYS_LONG, MONTHS, icon, bar, chart, toast, sheet, closeSheet, duration, moment, time, since, until } from './ui.js';
import { dateField, toMs } from './dates.js';
import { today, attempt, sheetHead, openHabit } from './app.js';
import { kpi, card, width, table, heatmap } from './stats.js';
import { runCharts, carried } from './runcharts.js';
import { habitCharts, minuteOf, clock } from './habitcharts.js';
import { yearCharts } from './yearcharts.js';
import { tr } from './i18n.js';
import { GUEST } from './guest.js';

const dayOf = ms => L.todayNumber(state.prefs.day_start, new Date(ms));
// A public dashboard without times knows only the days of the entries, so gaps are counted in whole days.
const days = n => `${num(n)} ${plural(n, 'day', 'days')}`;
const gap = ms => state.hours ? duration(ms) : days(Math.round(ms / 86400000));
const sinceEvent = (e, t) => state.hours ? since(e.at) : t > e.day ? days(t - e.day) : tr('today');
const nowFor = t => state.hours ? Date.now() : toMs(date(t) + ' 12:00');
const place = i => tr`no. ${i.rank} of ${i.count}`;
const measures = n => `${num(n)} ${plural(n, 'run', 'runs')}`;
const times = (h, v) => h.unit ? amount(h, v) : num(v) + '×';

/** Bounds of the periods ending today: day, week, month, year and the ones before them. */
function periods(t) {
  const y = L.yearOf(t), m = L.monthOf(t), mon = L.monday(t);
  return {
    day: [t, t], prevDay: [t - 1, t - 1], week: [mon, t], prevWeek: [mon - 7, mon - 1],
    month: [L.firstOfMonth(y, m), t], prevMonth: [L.firstOfMonth(y, m - 1), L.firstOfMonth(y, m) - 1],
    year: [L.firstOfMonth(y, 0), t], prevYear: [L.firstOfMonth(y - 1, 0), L.firstOfMonth(y, 0) - 1],
  };
}

// ---------- tiles ----------

/** Content of a tile: [button, lines, bar]. */
export function trackTile(h, n) {
  return h.type === 'run' ? runTile(h) : loggedTile(h, n);
}
const recordBar = (label, value, p) => `<div class="goal"><span><small>${label}</small><small>${value}</small></span>${bar(p)}</div>`;

function loggedTile(h, n) {
  const t = today();
  const btn = GUEST ? '' : `<button class="pill" data-act="${n === t ? 'event-now' : 'event-form'}" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: add`}">+${num(h.step)}</button>`;
  if (n !== t) return [btn, [tr`That day: ${esc(times(h, L.eventSum(h, n, n)))}`], ''];
  if (h.type === 'tally') {
    const a = L.averages(h, t), before = a.first < t ? num(L.eventSum(h, t - 1, t - 1)) : null;
    return [btn, [`<b class="big">${esc(times(h, L.eventSum(h, t, t)))}</b>`,
      ...(before == null ? [] : [a.days > 1 ? tr`Yesterday ${before} · ${num(a.day, 1)} a day on average` : tr`Yesterday ${before}`])], ''];
  }
  const last = h.events.at(-1), p = periods(n), i = L.runInfo(L.gaps(h), nowFor(t));
  return [btn, [
    last ? `<b class="big">${sinceEvent(last, t)}</b>` : tr('No entries yet'),
    tr`Today ${num(L.eventSum(h, t, t))} · week ${num(L.eventSum(h, ...p.week))}`,
  ], i.done.length ? recordBar(tr('Record gap'), gap(i.record), i.record ? i.cur / i.record : 0) : ''];
}

function runTile(h) {
  const i = L.runInfo(h.runs, Date.now()), last = h.runs.at(-1);
  const btn = GUEST ? '' : i.open ? `<button class="tick on" data-act="run-stop" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: end run`}">${icon('stop')}</button>`
    : `<button class="tick play" data-act="run-start" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: start run`}">${icon('play')}</button>`;
  if (!i.open) return [btn, [last ? tr`Last: ${duration(last.ended - last.started)}` : GUEST ? tr('No runs yet') : tr('Tap to start')], i.record ? recordBar(tr('Record'), duration(i.record), 0) : ''];
  const lines = [`<b class="big">${since(i.open.started)}</b>`];
  if (i.done.length) lines.push(place(i));
  if (!i.done.length) return [btn, [...lines, tr('First run')], ''];
  return [btn, lines, i.recordAt > Date.now() ? recordBar(tr('To the record'), until(i.recordAt), i.cur / i.record) : recordBar(tr('New record'), tr`previous ${duration(i.record)}`, 1)];
}

// ---------- sheets ----------

/** Details for a given day, opened from the statistics. */
export function trackSheet(h, n) {
  if (L.isLogged(h)) {
    const list = h.events.filter(e => e.day === n).reverse(), last = h.events.at(-1);
    sheet(`${sheetHead(`${esc(h.icon)} ${esc(h.name)}`)}
      ${h.type === 'tally' ? '' : `<p class="muted">${last ? `${tr`Since the last one: <b class="white">${since(last.at)}`}</b>` : tr('No entries yet')}</p>`}
      ${n === today() ? `<button class="btn primary wide" data-act="event-now" data-h="${h.id}" data-reopen="1">${tr`Add now (+${num(h.step)})`}</button>` : ''}
      <h3>${esc(longDate(n))}: ${esc(times(h, L.eventSum(h, n, n)))}</h3>${eventList(h, list, true)}
      <div class="actions"><button class="btn" data-act="event-form" data-h="${h.id}">${tr('Other time or amount')}</button></div>`, 'small');
    return;
  }
  const i = L.runInfo(h.runs, Date.now());
  sheet(`${sheetHead(`${esc(h.icon)} ${esc(h.name)}`)}${runSummary(i)}
    ${i.open ? `<button class="btn primary wide" data-act="run-stop" data-h="${h.id}">${tr`${icon('stop')} End run`}</button>`
      : `<button class="btn primary wide" data-act="run-start" data-h="${h.id}">${tr`${icon('play')} Start now`}</button>`}
    <div class="actions"><button class="btn" data-act="run-form" data-h="${h.id}" ${i.open ? `data-s="${i.open.started}"` : ''}>${i.open ? tr('Correct the start') : tr('It started earlier')}</button>
    <button class="btn" data-act="run-form" data-h="${h.id}">${tr('Add a past run')}</button></div>`, 'small');
}

function runSummary(i) {
  if (!i.count) return tr('<p class="muted">Press start and the timer begins. Every start and stop goes into the statistics.</p>');
  if (!i.open) return `<p class="muted">${tr`Nothing is running now. Record: ${duration(i.record)}.`}</p>`;
  return `<p class="huge">${since(i.open.started)}</p><p class="muted">${tr`Since ${moment(i.open.started)}`}</p>
    ${i.done.length ? `<div class="facts"><span>${tr`Now: <b>${place(i)}</b></span><span>Record: <b>${duration(i.record)}</b></span>
      <span>${i.recordAt > Date.now() ? `${tr`To the record: <b>${until(i.recordAt)}`}</b>` : tr('<b>This is a new record</b>')}</span>
      ${i.nextAt ? `<span>${tr`To no. ${i.rank - 1}: <b>${until(i.nextAt)}`}</b></span>` : ''}`}</div>` : ''}`;
}

function eventList(h, list, short = false) {
  if (!list.length) return tr('<p class="muted">No entries.</p>');
  return `<ul class="sessions">${list.map(e => `<li><span>${!state.hours ? date(e.day) : short ? time(e.at) : moment(e.at)}</span><b>${esc(times(h, e.amount))}</b>${GUEST ? '' : `
    <button class="round" data-act="event-del" data-h="${h.id}" data-at="${e.at}" ${short ? 'data-reopen="1"' : ''} aria-label="${tr`Delete entry from ${moment(e.at)}`}">${icon('close')}</button>`}</li>`).join('')}</ul>`;
}

/** List of entries of a regular habit with an amount or time; short = a single day, in the habit sheet. */
export function logList(h, rows, short = false) {
  if (!rows.length) return tr('<p class="muted">No entries.</p>');
  const when = r => {
    const d = short ? '' : date(r.day);
    if (!state.hours) return d;
    if (r.at == null) return (d && d + ', ') + tr('no time');
    if (dayOf(r.at) !== r.day) return (d && d + ', ') + tr('added ') + moment(r.at);
    return short ? time(r.at) : moment(r.at);
  };
  const what = r => r.seconds ? tr`timer ${r.seconds < 60 ? r.seconds + ' s' : amount(h, r.amount)}` : amount(h, r.amount);
  return `<ul class="sessions">${rows.map(r => `<li><span>${when(r)}</span><b>${esc(what(r))}</b>${r.at == null || GUEST ? '' : `
    <button class="round" ${r.seconds ? `data-act="session-del" data-s="${r.at}"` : `data-act="event-del" data-at="${r.at}"`} data-h="${h.id}" ${short ? 'data-reopen="1"' : ''} aria-label="${tr`Delete entry from ${moment(r.at)}`}">${icon('close')}</button>`}</li>`).join('')}</ul>
    ${state.hours && rows.some(r => r.at == null) ? tr('<p class="hint">“No time” marks entries made before the version that saves the time.</p>') : ''}`;
}

let selectedDay = null; // the day from which the form was opened
export const setTrackDay = n => { selectedDay = n; };

function eventForm(h) {
  const now = Date.now(), t = today(), n = selectedDay ?? t;
  const start = n === t ? now : toMs(date(n) + ' 12:00');
  sheet(`${sheetHead(tr`${esc(h.name)}: new entry`)}<form class="form" data-form="event" data-h="${h.id}">
    <label>${tr`When${dateField('at', moment(start), { time: true, required: true, min: L.isLogged(h) ? undefined : date(h.start) + ' 00:00', max: moment(now) })}`}</label>
    <label>${tr`Amount${h.unit ? ` (${esc(h.unit)})` : ''}`}<input name="amount" type="number" inputmode="decimal" min="0.01" max="9999999" step="any" required value="${h.step}"></label>
    <button class="btn primary wide">${tr('Add')}</button></form>`, 'small');
}

function runForm(h, run) {
  const now = Date.now();
  sheet(`${sheetHead(run ? tr('Edit run') : tr('Add run'))}<form class="form" data-form="run" data-h="${h.id}" ${run ? `data-s="${run.started}"` : ''}>
    <label>${tr`Start${dateField('start', moment(run?.started ?? now), { time: true, required: true, max: moment(now) })}`}</label>
    <label>${tr`End${dateField('end', run?.ended ? moment(run.ended) : '', { time: true, max: moment(now) })}`}</label>
    <p class="hint">${tr('An empty end means the run is still going.')}</p><p class="error" role="alert" hidden></p>
    <button class="btn primary wide">${tr('Save')}</button>${run ? `<button type="button" class="btn plain danger" data-act="run-del" data-h="${h.id}" data-s="${run.started}">${tr('Delete run')}</button>` : ''}</form>`, 'small');
}

function stopForm(h) {
  const i = L.runInfo(h.runs, Date.now()), now = Date.now();
  if (!i.open) return;
  sheet(`${sheetHead(tr('End the run?'))}<p class="huge">${since(i.open.started)}</p>${i.done.length ? `<p class="muted">${place(i)}</p>` : ''}
    <form class="form" data-form="stop" data-h="${h.id}" data-s="${i.open.started}" data-now="${moment(now)}">
    <label>${tr`When did it end?${dateField('end', moment(now), { time: true, required: true, min: moment(i.open.started), max: moment(now) })}`}</label>
    <p class="error" role="alert" hidden></p>
    <button class="btn primary wide" name="go" value="1">${tr('End and start again')}</button><button class="btn wide" name="go" value="">${tr('Just end')}</button></form>`, 'small');
}

/** The field is precise to the minute: if left unchanged, the original seconds stay. */
const parse = (value, original) => original && value === moment(original) ? original : toMs(value);

export async function trackSubmit(f, v, submitter) {
  const h = habit(f.dataset.h), err = $('.error', f), now = Date.now();
  const fail = m => { err.textContent = m; err.hidden = false; };
  if (f.dataset.form === 'event') {
    let at = Math.min(now, parse(v.at, null));
    while (h.events.some(e => e.at === at)) at++; // two entries within the same minute
    push(addOp(h, at, L.ds(dayOf(at)), +v.amount));
    closeSheet();
    toast(tr`${h.name}: added`, () => push({ t: 'event.delete', h: h.id, at }));
  }
  if (f.dataset.form === 'stop') {
    const started = +f.dataset.s, ended = v.end === f.dataset.now ? now : parse(v.end, null);
    if (ended <= started) return fail(tr('The end must be later than the start.'));
    const again = !!submitter?.value, before = L.runInfo(h.runs, now);
    push({ t: 'run.stop', h: h.id, started, ended }, ...(again ? [{ t: 'run.start', h: h.id, started: ended }] : []));
    closeSheet();
    const record = before.done.length && ended - started > before.record;
    toast(`${record ? tr('New record: ') : tr('Saved: ')}${duration(ended - started)}`, () => push(...(again ? [{ t: 'run.delete', h: h.id, started: ended }] : []), { t: 'run.save', h: h.id, old: started, started, ended: null }));
  }
  if (f.dataset.form === 'run') {
    const old = h.runs.find(r => r.started === +f.dataset.s), started = parse(v.start, old?.started), ended = v.end ? parse(v.end, old?.ended) : null;
    if (ended !== null && ended <= started) return fail(tr('The end must be later than the start.'));
    if (started > now || ended > now) return fail(tr("The date can't be in the future."));
    const b = $('button.wide', f);
    b.disabled = true;
    try { await pushOnline({ t: 'run.save', h: h.id, old: old?.started, started, ended }); closeSheet(); toast(tr('Run saved')); }
    catch (e) { fail(e.message); }
    b.disabled = false;
  }
}

/** A bad habit and a count have only events; for the others an entry also increases the day total. */
const addOp = (h, at, day, v) => L.isLogged(h) ? { t: 'event.add', h: h.id, at, day, amount: v } : { t: 'entry.add', h: h.id, at, day, delta: v };

export const trackActions = {
  'event-now': el => {
    const h = habit(el.dataset.h), at = Date.now(), last = h.events.at(-1);
    push({ t: 'event.add', h: h.id, at, day: L.ds(dayOf(at)), amount: h.step });
    if (el.dataset.reopen) trackSheet(habit(h.id), today());
    toast(tr`${h.name}: added at ${time(at)}${h.type === 'tally' ? tr`, today ${num(L.eventSum(habit(h.id), today(), today()))}` : last ? tr`, gap ${duration(at - last.at)}` : ''}`, () => { push({ t: 'event.delete', h: h.id, at }); if ($('#sheet').open) closeSheet(); });
  },
  'event-form': el => eventForm(habit(el.dataset.h)),
  'event-del': el => {
    const h = habit(el.dataset.h), at = +el.dataset.at, e = h.events.find(x => x.at === at);
    if (!e) return;
    push({ t: 'event.delete', h: h.id, at });
    if (el.dataset.reopen) openHabit(h.id);
    toast(tr('Entry deleted'), () => { push(addOp(h, at, L.ds(e.day), e.amount)); if (el.dataset.reopen && $('#sheet').open) openHabit(h.id); });
  },
  'run-start': el => {
    const h = habit(el.dataset.h), started = Date.now();
    if (h.runs.some(r => r.ended == null)) return;
    push({ t: 'run.start', h: h.id, started });
    if ($('#sheet').open) closeSheet();
    toast(tr`${h.name}: timer started`, () => push({ t: 'run.delete', h: h.id, started }));
  },
  'run-stop': el => stopForm(habit(el.dataset.h)),
  'run-form': el => { const h = habit(el.dataset.h); runForm(h, h.runs.find(r => r.started === +el.dataset.s)); },
  'run-del': async el => {
    const h = habit(el.dataset.h), r = h.runs.find(x => x.started === +el.dataset.s);
    if (r && await attempt(() => pushOnline({ t: 'run.delete', h: h.id, started: r.started }))) {
      closeSheet();
      toast(tr('Run deleted'), () => push({ t: 'run.save', h: h.id, started: r.started, ended: r.ended }));
    }
  },
};

// ---------- statistics ----------

/** Card in the overall statistics. */
export function trackOverview(list, t) {
  const p = periods(t), tally = list.filter(h => h.type === 'tally'), bad = list.filter(h => h.type === 'bad'), runs = list.filter(h => h.type === 'run'), now = Date.now();
  const link = h => `<a href="#statistics/${h.id}">${esc(h.icon)} ${esc(h.name)}</a>`;
  const grid = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const avg = v => v == null ? '–' : num(v, 1), sums = h => ['day', 'week', 'month', 'year'].map(k => num(L.eventSum(h, ...p[k])));
  return (tally.length ? card(tr('Counting'), '', grid([tr('Habit'), tr('Today'), tr('Week'), tr('Month'), tr('Year'), tr('Average a day'), tr('Average a month')],
    tally.map(h => { const a = L.averages(h, t); return [link(h), ...sums(h), avg(a.day), (a.day != null && !a.months ? '≈ ' : '') + avg(a.month)]; })), 'wide') : '')
    + (bad.length ? card(tr('Bad habits'), '', grid([tr('Habit'), tr('Since the last one'), tr('Today'), tr('Week'), tr('Month'), tr('Year'), tr('Record gap')],
    bad.map(h => { const i = L.runInfo(L.gaps(h), nowFor(t)); return [link(h), h.events.length ? sinceEvent(h.events.at(-1), t) : '–', ...sums(h), h.events.length ? gap(Math.max(i.record, i.cur)) : '–']; })), 'wide') : '')
    + (runs.length ? card(tr('Long timers'), '', grid([tr('Habit'), tr('Running for'), tr('Rank'), tr('To the record'), tr('Record'), tr('Average'), tr('Runs')],
      runs.map(h => { const i = L.runInfo(h.runs, now); return [link(h), i.open ? since(i.open.started) : '–', i.open ? tr`${i.rank} of ${i.count}` : '–', i.recordAt > now ? until(i.recordAt) : i.recordAt ? tr('new record') : '–', i.count ? duration(Math.max(i.record, i.cur)) : '–', i.avg == null ? '–' : duration(i.avg), num(i.count)]; })), 'wide') : '');
}

let group = 'd';
export const GROUPS = { d: tr('Per day'), w: tr('Weekly'), m: tr('Monthly'), y: tr('Yearly') };
export const groupButtons = () => `<div class="seg" role="group" aria-label="${tr('Split')}">${Object.entries(GROUPS).map(([k, n]) => `<button data-act="group" data-g="${k}" aria-pressed="${k === group}">${n}</button>`).join('')}</div>`;
export const setGroup = g => { group = g; };

/** Periods of the chart: 30 days, 26 weeks, 12 months or all years. */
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
  return h.type === 'run' ? runStats(h) : loggedStats(h, t);
}

/** This day, week and month against the previous one up to the same day and time; years have their own card in yearcharts.js. */
function compare(h, t, first) {
  const y = L.yearOf(t), m = L.monthOf(t), mon = L.monday(t), F = L.firstOfMonth, at = minuteOf(Date.now()), later = [];
  const fy = L.yearOf(first), fm = L.monthOf(first), skip = (a, b, c) => a === first ? b : c; // a period that began halfway through isn't compared
  // [name, labels, start, previous start, the same day of the previous period, its last possible day, day of the first comparison]
  const rows = [
    [tr('Day to day'), [tr('today'), tr('yesterday by this time'), tr('all of yesterday')], t, t - 1, t - 1, t - 1, first + 1],
    [tr('Week to week'), [tr('this week|period'), tr('last week by this point'), tr('all of last week')], mon, mon - 7, t - 7, mon - 1, skip(L.monday(first), first + 7, L.monday(first) + 14)],
    [tr('Month to month'), [tr('this month|period'), tr('last month by this point'), tr('all of last month')], F(y, m), F(y, m - 1), F(y, m - 1) + t - F(y, m), F(y, m) - 1, skip(F(fy, fm), F(fy, fm + 1), F(fy, fm + 2))],
  ];
  const items = rows.map(([name, labels, a, before, same, cap, from]) => {
    if (t < from) { later.push(`${name}: ${date(from)}`); return ''; }
    const now = L.eventSum(h, a, t), whole = L.eventSum(h, before, a - 1);
    // a shorter month has no such day, so it counts to its end
    const then = L.eventSum(h, before, Math.min(same - 1, cap)) + (same > cap ? 0 : h.events.reduce((s, e) => e.day === same && minuteOf(e.at) <= at ? s + e.amount : s, 0));
    const diff = Math.round((now - then) * 100) / 100, sign = diff > 0 ? '+' : '−', top = Math.max(now, whole, 1e-9);
    const row = (label, v) => `<div><small>${label}</small>${bar(v / top)}<b>${esc(times(h, v))}</b></div>`;
    return `<li><p><b class="white">${name}</b> ${diff ? `${sign}${esc(times(h, Math.abs(diff)))}${then ? ` (${sign}${num(Math.abs(diff / then * 100), 0)}%)` : ''}` : tr('the same')}</p>${row(labels[0], now)}${row(labels[1], then)}${row(labels[2], whole)}</li>`;
  }).join('');
  return card(tr('Comparisons'), tr`As of ${clock(at)}, against the same point of the previous period`, (items ? `<ul class="links">${items}</ul>` : '')
    + (later.length ? `<p class="keys">${tr('Coming soon')}: ${later.join(' · ')}</p>` : ''), 'wide');
}

function loggedStats(h, t) {
  if (!h.events.length) return tr('<p class="muted">Statistics appear after the first entry.</p>');
  const p = periods(t), S = k => L.eventSum(h, ...p[k]), A = v => esc(times(h, v)), now = nowFor(t), last = h.events.at(-1);
  const first = Math.min(h.start, h.events[0].day), days = t - first + 1, total = L.eventSum(h, first, t), i = L.runInfo(L.gaps(h), now);
  const withEvents = new Set(h.events.map(e => e.day)).size;
  const items = columns(t, first).map(([a, b, label, long]) => { const value = L.eventSum(h, a, b); return { label, long, value, tip: `${long}\n${times(h, value)}` }; });
  const wd = DAYS.map((d, k) => {
    let c = 0, s = 0;
    for (const e of h.events) if (L.weekday(e.day) === k) s += e.amount;
    for (let n = first; n <= t; n++) if (L.weekday(n) === k) c++;
    return { label: d, value: c ? s / c : null, tip: `${DAYS_LONG[k]}\n${c ? tr('average ') + num(s / c, 1) : tr('no data')}` };
  });
  const more = habitCharts(h, t, first), tally = h.type === 'tally', avg = L.averages(h, t), mean = tally && (group === 'd' ? avg.day : group === 'm' && avg.months ? avg.month : null);
  const without = kpi(tr('Days without'), num(days - withEvents), tr`of ${num(days)} ${plural(days, 'day|of', 'days')}`);
  return `<div class="kpis">${tally ? `${kpi(tr('Today'), A(S('day')), first < t ? tr`yesterday: ${num(S('prevDay'))}` : '')}
    ${kpi(tr('Average a day'), avg.day == null ? '–' : A(Math.round(avg.day * 10) / 10), avg.day == null ? tr('from tomorrow') : tr`from ${num(avg.days)} ${plural(avg.days, 'full day', 'full days')}`)}
    ${kpi(tr('Average a month'), avg.month == null ? '–' : (avg.months ? '' : '≈ ') + A(Math.round(avg.month * 10 ** +!!avg.months) / 10 ** +!!avg.months), avg.month == null ? '' : avg.months ? tr`from ${num(avg.months)} ${plural(avg.months, 'full month', 'full months')}` : tr('estimated from the daily average'))}
    ${kpi(tr('Total|amount'), A(total), tr`from ${date(first)}`)}${without}</div>` : `${kpi(tr('Since the last one'), sinceEvent(last, t), state.hours ? moment(last.at) : date(last.day))}
    ${kpi(tr('Today'), A(S('day')), tr`yesterday: ${num(S('prevDay'))}`)}${kpi(tr('This week'), A(S('week')), tr`previous: ${num(S('prevWeek'))}`)}
    ${kpi(tr('This month'), A(S('month')), tr`previous: ${num(S('prevMonth'))}`)}${kpi(tr('This year'), A(S('year')), tr`previous: ${num(S('prevYear'))}`)}
    ${kpi(tr('On average'), esc(num(total / days, 1)) + tr(' a day'), tr`${num(total / days * 7, 1)} a week`)}
    ${kpi(tr('Longest gap'), gap(Math.max(i.record, i.cur)), i.cur >= i.record ? tr('running now') : '')}
    ${kpi(tr('Average gap'), i.avg == null ? '–' : gap(i.avg), i.avg == null ? tr('after the second entry') : tr`of ${num(i.done.length)} ${plural(i.done.length, 'finished', 'finished')}`)}
    ${without}</div>`}
  <div class="cols">${tally && state.hours ? compare(h, t, first) : ''}${card(GROUPS[group], '', chart(items, { width: width(true), title: GROUPS[group], ref: mean ? { value: mean, name: tr('average') } : undefined }) + table([tr('Period'), tr('Amount')], items.map(x => [x.long, A(x.value)])), 'wide')}
    ${more.top}
    ${card(tr('Days of the week'), tr('Average amount'), chart(wd, { width: width(), title: tr('Days of the week') }))}
    ${!state.hours ? '' : card(tr('Time of day'), tr('Amount by hour'), hourChart(h.events.map(e => [e.at, e.amount]), tr('Time of day')))}
    ${more.more}${yearCharts(h, t)}
    <section class="card wide heat">${heatmap(null, t, h)}</section>
    <section class="card wide"><div class="cardhead"><h2>${tr('Entries')}</h2></div>${eventList(h, h.events.slice(-100).reverse())}</section></div>`;
}

function runStats(h) {
  const now = Date.now(), i = L.runInfo(h.runs, now);
  if (!i.count) return `<p class="muted">${tr('Statistics appear after the first run.')}</p>`;
  const years = L.runsByYear(h.runs, now), last = h.runs.slice(-40);
  const biggest = Math.max(i.record, i.cur), unit = biggest >= 2 * 86400000 ? [86400000, tr('days')] : [3600000, 'h'];
  const items = last.map(r => { const len = (r.ended ?? now) - r.started; return { label: moment(r.started).slice(0, 10), value: len / unit[0], tip: `${moment(r.started)}\n${duration(len)}${r.ended == null ? tr('\nrunning') : ''}` }; });
  const ranked = [...i.done, ...(i.open ? [{ ...i.open, len: i.cur, now: true }] : [])].sort((a, b) => b.len - a.len || (a.now ? 1 : -1));
  const row = (r, k) => `<li ${r.now ? 'class="now"' : ''}><em>${k + 1}.</em><b>${r.now ? since(r.started) : duration(r.len)}</b><span>${r.now ? tr('running since ') : ''}${moment(r.started)}</span>${GUEST ? '' : `
    <button class="round" data-act="run-form" data-h="${h.id}" data-s="${r.started}" aria-label="${tr`Edit run from ${moment(r.started)}`}">${icon('edit')}</button>`}</li>`;
  const top = ranked.slice(0, 10), at = ranked.findIndex(r => r.now), more = runCharts(h, now);
  return `<div class="kpis">${i.open ? kpi(tr('Running now'), since(i.open.started), tr`from ${moment(i.open.started)}`) + kpi(tr('Place in the ranking'), tr`#${i.rank}`, tr`of ${i.count}${i.nextAt ? tr`, to no. ${i.rank - 1}: ${until(i.nextAt)}` : ''}`)
      + kpi(tr('To the record'), i.recordAt > now ? until(i.recordAt) : i.done.length ? tr('New record') : '–', i.done.length ? tr`record: ${duration(i.record)}` : tr('this is the first run'))
    : kpi(tr('Now'), tr('Nothing is running'), '') + kpi(tr('Record'), duration(i.record), moment(i.done[0].started))}
    ${kpi(tr('Average run'), i.avg == null ? '–' : duration(i.avg), tr('finished runs only'))}${kpi(tr('Runs'), num(i.count), years.map(y => `${y.year}: ${y.count}`).slice(0, 3).join(', '))}</div>
  <div class="cols">
    ${more.big}
    ${card(tr('Year by year'), tr('A run belongs to the year it started in, and its time is split between years'), `<div class="scroll"><table><thead><tr><th>${tr('Year')}</th><th>${tr('Runs')}</th><th>${tr('Average')}</th><th>${tr('Longest')}</th><th>${tr('Total|time')}</th></tr></thead><tbody>${years.map(y => `<tr><td>${y.year}</td><td>${num(y.count)}</td>${[y.avg, y.best].map(v => `<td>${y.count ? duration(v) : '–'}</td>`).join('')}<td>${y.total ? duration(y.total) : '–'}</td></tr>${y.count || !y.carry ? '' : `<tr class="note"><td colspan="5">${carried(y.carry, y.year)}</td></tr>`}`).join('')}</tbody></table></div>`, 'wide')}
    ${card(tr('Run lengths'), tr`The last ${measures(last.length)}, in ${unit[1] === 'h' ? tr('hours') : tr('days|in')}`, chart(items, { width: width(), title: tr('Run lengths'), ref: i.avg == null ? undefined : { value: i.avg / unit[0], name: tr('average') } }))}
    ${card(tr('When they end'), tr('Number of runs by ending hour'), i.done.length ? hourChart(i.done.map(r => [r.ended, 1]), tr('Ending hour')) : tr('<p class="muted">None has ended yet.</p>'))}
    ${more.small}${more.week}
    ${card(tr('Ranking'), '', `<ol class="sessions runs ranked">${top.map(row).join('')}${at > 9 ? row(ranked[at], at) : ''}</ol>`)}
    <section class="card ${h.runs.length > 6 ? 'fill' : ''}"><div class="cardhead"><h2>${tr('History')}</h2></div><ul class="sessions runs">${h.runs.slice(-100).reverse().map(r => `<li ${r.ended == null ? 'class="now"' : ''}><b>${r.ended == null ? since(r.started) : duration(r.ended - r.started)}</b><span>${moment(r.started)} – ${r.ended == null ? tr('running') : moment(r.ended)}</span>${GUEST ? '' : `
      <button class="round" data-act="run-form" data-h="${h.id}" data-s="${r.started}" aria-label="${tr`Edit run from ${moment(r.started)}`}">${icon('edit')}</button>`}</li>`).join('')}</ul></section></div>`;
}
