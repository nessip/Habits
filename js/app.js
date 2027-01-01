import { state, listen, sync, push, pushOnline, pending, api, wipe, fresh, habit } from './store.js';
import * as L from './logic.js';
import { $, esc, num, plural, minutes, amount, clock, date, longDate, moment, DAYS, DAYS_LONG, MONTHS_LONG, icon, ring, bar, inkOn, morph, toast, placeToast, sheet, closeSheet, initTooltip, tickDurations, PERIODS } from './ui.js';
import { statsView, heatmap, ranking, statsActions } from './stats.js';
import { trackTile, trackSheet, trackSubmit, trackActions, setTrackDay, logList } from './track.js';
import { calendar, toggleCalendar } from './dates.js';
import { look, visitsCard } from './visits.js';
import { openEditor, templatesView, editorActions } from './editor.js';
import { tr, LANG, setLang } from './i18n.js';
import { setDesign } from './design.js';
import { shareActions, shareSubmit } from './shares.js';
import { GUEST } from './guest.js';

const app = $('#app');
/** A guest's device may be in another time zone, so the server says which day it is for the owner. */
export const today = () => state.share ? L.dn(state.share.today) : L.todayNumber(state.prefs.day_start);
let selected = today(), lastToday = selected, installPrompt = null, alarm = null, wakeLock = null, audio = null, tickPrev = null;
let shown = 'today', homeY = 0, home = null; // home = scroll position to come back to after looking at a habit's statistics
let revealed = false; // hidden habits revealed with the link, until the app is closed
/** The day an entry from the statistics goes to: the one picked on the main screen if the habit was opened there. */
export const entryDay = () => selected;
export const fromHome = () => GUEST ? state.habits.length > 1 : home !== null;
export const active = () => state.habits.filter(h => !h.archived);

const VIEWS = { today: [tr('Today'), 'today'], habits: [tr('Habits'), 'list'], statistics: [tr('Statistics'), 'stats'], settings: [tr('Settings'), 'settings'] };
const OLD_VIEWS = { dzis: 'today', nawyki: 'habits', statystyki: 'statistics', ustawienia: 'settings' }; // addresses from bookmarks and shortcuts saved before the rename
const route = () => { const r = location.hash.slice(1).split('/'); r[0] = OLD_VIEWS[r[0]] || r[0]; return VIEWS[r[0]] ? r : ['today']; };

// ---------- shell ----------

/** Date and time to the second. */
function wallClock() {
  const now = Date.now(), text = moment(now);
  return `<p class="wallclock"><b>${text.slice(11)}:${String(new Date(now).getSeconds()).padStart(2, '0')}</b><small>${text.slice(0, 10)}</small></p>`;
}
function tickClock() {
  const el = $('.wallclock');
  if (el && !document.hidden) el.outerHTML = wallClock();
  setTimeout(tickClock, 1000 - Date.now() % 1000 + 5); // right after the second changes
}

export function render() {
  if (GUEST) return renderGuest();
  if (state.need === 'install') { location.replace('install.php'); return; }
  if (state.need === 'login') return renderLogin();
  if (!state.loaded) {
    morph(app, `<main class="auth"><h1>Habits</h1><p class="muted">${state.online && !state.error ? tr('Loading…') : esc(state.error || tr("Can't reach the server."))}</p>
      ${state.online && !state.error ? '' : tr('<button class="btn" data-act="retry">Try again</button>')}</main>`);
    return;
  }
  const [view, arg] = route();
  const nav = Object.entries(VIEWS).map(([k, [name, ic]]) => `<a href="#${k}" ${k === view ? 'aria-current="page"' : ''}>${icon(ic)}<span>${name}</span></a>`).join('');
  const body = { today: todayView, habits: habitsView, statistics: () => statsView(arg), settings: settingsView }[view]();
  morph(app, `
    <header class="top">
      <a class="brand" href="#today"><img src="img/icon-192.png" alt="" width="40" height="40"><b>Habits</b></a>
      <nav aria-label="${tr('Main')}">${nav}</nav>
      ${wallClock()}
    </header>
    ${!state.failed ? '' : `<p class="offline" role="status">${icon('offline')} ${state.error ? esc(state.error) : tr("You're offline.")} ${!pending() ? tr("You're seeing the last downloaded data.") : tr`${pending()} ${plural(pending(), 'change is waiting', 'changes are waiting')} to be sent.`}</p>`}
    <main data-key="${view}">${body}</main>
    ${timerBar()}`);
  const heat = $('.heat-scroll');
  if (heat && !heat.dataset.scrolled) { heat.scrollLeft = heat.scrollWidth; heat.dataset.scrolled = 1; }
  tick();
  const left = L.dayScore(active(), today()).left.length;
  (left ? navigator.setAppBadge?.(left) : navigator.clearAppBadge?.())?.catch(() => {});
}

/** A public dashboard: today's tiles and the statistics, or one habit. */
function renderGuest() {
  if (state.need || !state.loaded) {
    const title = { expired: tr('This link has expired'), off: tr('Dashboard turned off'), gone: tr('No such dashboard') }[state.need], waiting = !state.failed;
    document.title = 'Habits';
    morph(app, `<main class="auth"><img src="img/icon-192.png" alt="" width="72" height="72"><h1>${title || (waiting ? 'Habits' : tr("Can't load the dashboard"))}</h1>
      <p class="muted">${title ? tr('Ask the person who sent it to you for a new one.') : waiting ? tr('Loading…') : esc(state.error || tr("Can't reach the server."))}</p>
      ${title || waiting ? '' : tr('<button class="btn" data-act="retry">Try again</button>')}</main>`);
    return;
  }
  const { name, offset } = state.share, t = today(), [view, arg] = route(), list = state.habits, one = list.length === 1 ? list[0].id : view === 'statistics' && list.some(h => h.id === +arg) ? arg : null;
  const tiles = one ? [] : active().filter(h => h.type === 'run' || (L.isLogged(h) ? t >= h.start || h.events.length : L.planOn(h, t)));
  document.title = `${name} · Habits`;
  morph(app, `<header class="top"><a class="brand" href="#today"><img src="img/icon-192.png" alt="" width="40" height="40"><b>${esc(name)}</b></a><p class="readonly muted">${tr('Public dashboard')}</p></header>
    ${state.failed ? `<p class="offline" role="status">${icon('offline')} ${state.error ? esc(state.error) : tr("You're offline.")} ${tr("You're seeing the last downloaded data.")}</p>` : ''}
    <main data-key="g${one || ''}">${tiles.length ? `<section class="tiles" aria-label="${tr('Today')}">${tiles.map(h => tile(h, t)).join('')}</section>` : ''}<div>${statsView(one)}</div>
    ${(state.hours || list.some(h => h.type === 'run')) && offset !== -new Date().getTimezoneOffset() ? `<p class="hint">${tr('Times are shown in the time zone of your device.')}</p>` : ''}</main>`);
  const heat = $('.heat-scroll');
  if (heat && !heat.dataset.scrolled) { heat.scrollLeft = heat.scrollWidth; heat.dataset.scrolled = 1; }
}

function renderLogin() {
  if ($('#login')) return;
  morph(app, `<main class="auth"><img src="img/icon-192.png" alt="" width="72" height="72"><h1>Habits</h1>
    <form id="login" class="form"><input type="text" name="username" value="habits" autocomplete="username" hidden>
      <label>${tr('Password')}<input name="password" type="password" required autocomplete="current-password" autofocus></label>
      <p class="error" role="alert" hidden></p><button class="btn primary">${tr('Log in')}</button></form></main>`);
}

// ---------- today ----------

function todayView() {
  const t = today(), habits = active(), n = selected;
  if (!habits.length) return templatesView();
  const s = L.dayScore(habits, n), mon = L.monday(n);
  const week = [...Array(7)].map((_, i) => {
    const d = mon + i, score = d <= t ? L.dayScore(habits, d).score || 0 : 0;
    return `<button data-act="day" data-day="${d}" ${d === n ? 'aria-current="date"' : ''} ${d > t ? 'disabled' : ''} aria-label="${esc(longDate(d))}"><small>${DAYS[i]}</small>${ring(score, 44, 5, `<b>${L.utc(d).getUTCDate()}</b>`)}</button>`;
  }).join('');
  const title = n === t ? tr('Today') : n === t - 1 ? tr('Yesterday') : DAYS_LONG[L.weekday(n)].replace(/^./, c => c.toUpperCase());
  const tiles = habits.filter(h => h.type === 'run' ? n === t : L.isLogged(h) ? n >= h.start || L.eventSum(h, n, n) > 0 : L.planOn(h, n));
  const hidden = tiles.filter(h => h.hidden), shown = tiles.filter(h => revealed || !h.hidden);
  const upcoming = habits.filter(h => h.start > t && !L.isTracked(h) && (revealed || !h.hidden));
  const names = s.left.filter(h => revealed || !h.hidden).map(h => h.name), secret = s.left.length - names.length;
  if (secret) names.push(`${secret} ${plural(secret, 'hidden', 'hidden')}`);
  const left = names.length > 1 ? names.slice(0, -1).join(', ') + tr(' and ') + names.at(-1) : names[0];
  return `
  <div class="dayhead">
    <div><button class="datepick" data-act="pick-day" aria-label="${tr`Pick a day, now ${longDate(n)}`}">${esc(longDate(n))} ${icon('down')}</button><h1>${title}</h1></div>
    <div class="week"><button class="round" data-act="week" data-d="-7" aria-label="${tr('Previous week')}">${icon('left')}</button>${week}<button class="round" data-act="week" data-d="7" aria-label="${tr('Next week')}" ${mon + 7 > t ? 'disabled' : ''}>${icon('right')}</button></div>
  </div>
  <div class="dash">
    <section class="tiles" aria-label="${tr('Habits')}">${shown.map(h => tile(h, n)).join('') || (hidden.length ? '' : tr('<p class="muted">There were no habits that day.</p>'))}
      ${hidden.length ? `<button class="btn plain reveal" data-act="reveal" aria-expanded="${revealed}">${revealed ? tr('Hide hidden habits') : tr`Show all (+${hidden.length})`} ${icon(revealed ? 'up' : 'down')}</button>` : ''}
      ${upcoming.map(h => `<p class="soon">${tr`${esc(h.icon)} ${esc(h.name)}: starts ${date(h.start)}`}</p>`).join('')}</section>
    <section class="card summary">${ring(s.score || 0, 162, 16, `<b>${s.total ? Math.round(s.score * 100) + '%' : '–'}</b>`)}
      <div><h2>${s.total ? tr`${s.done} of ${s.total} ${plural(s.total, 'done', 'done')}` : tr('Nothing due')}</h2>
      <p>${left ? tr('Left: ') + esc(left) + '.' : s.total ? tr('All done.') : tr('Weekly, monthly and yearly habits have their own counters.')}</p></div></section>
    <section class="card rank">${ranking(habits.filter(h => revealed || !h.hidden), t)}</section>
    <section class="card heat">${heatmap(state.habits, t)}</section>
  </div>`;
}

/** The last 30 days as small columns, visible in the technical look; a long timer shows its last 30 runs instead. */
function strip(h, n) {
  let v;
  if (h.type === 'run') { const r = h.runs.slice(-30).map(r => (r.ended ?? Date.now()) - r.started), m = Math.max(...r, 1); v = r.map(x => x / m); }
  else {
    const days = Array.from({ length: 30 }, (_, i) => n - 29 + i), raw = days.map(d => L.isLogged(h) ? L.eventSum(h, d, d) : L.entry(h, d).value);
    const top = Math.max(...raw, 1e-9);
    v = raw.map((x, i) => !L.isLogged(h) && !L.isGoal(h) ? L.progress(h, days[i]) : x / top);
  }
  return `<span class="strip" aria-hidden="true">${v.map(x => `<i style="--v:${x.toFixed(2)}"></i>`).join('')}</span>`;
}

function tile(h, n) {
  if (L.isTracked(h)) {
    const [btn, lines, bottom] = trackTile(h, n);
    return `<article class="tile" data-key="t${h.id}" style="--hc:${h.color};--ink:${inkOn(h.color)}">
      <div class="row"><span class="emoji" aria-hidden="true">${esc(h.icon)}</span><span class="grow"></span><span class="btns">${btn}</span></div>
      <a class="name" href="#statistics/${h.id}">${esc(h.name)}</a><div class="info">${lines.map(l => `<p>${l}</p>`).join('')}</div>${strip(h, n)}${bottom}</article>`;
  }
  const p = L.planOn(h, n), e = L.entry(h, n), t = today(), done = L.isDone(h, n), goal = L.goalInfo(h, n);
  const month = p.freq === 'monthly' && L.monthInfo(h, n, t);
  const running = state.timer?.h === h.id && L.dn(state.timer.day) === n;
  const step = `<button class="pill" data-act="add" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: add ${esc(amount(h, h.step))}`}">+${num(h.step)}</button>`;
  let btn;
  if (h.type === 'check') {
    btn = `<button class="tick ${done ? 'on' : ''}" data-act="toggle" data-h="${h.id}" aria-pressed="${done}" aria-label="${tr`${esc(h.name)}: done`}">${done ? icon('check') : ''}</button>`;
  } else if (h.type === 'time' && n === t) {
    btn = `<button class="tick play ${running ? 'on' : ''}" data-act="${running ? 'timer-stop' : 'timer-start'}" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: ${running ? tr('stop') : tr('start')} timer`}">${icon(running ? 'stop' : 'play')}</button>${step}`;
  } else {
    btn = (goal ? '' : ring(L.progress(h, n), 50, 6)) + step;
  }
  if (GUEST) btn = h.type === 'check' ? `<span class="tick ${done ? 'on' : ''}">${done ? icon('check') : ''}</span>` : goal ? '' : ring(L.progress(h, n), 50, 6);
  const lines = [];
  let bars;
  if (goal) {
    lines.push(tr`Today ${esc(amount(h, goal.today))}${goal.dayNeed > 0 ? ` ${tr`of ${esc(amount(h, up(h, goal.dayNeed)))}`}` : ''}`);
    bars = `<div class="goal">
      ${goal.single ? '' : `<span><small>${MONTHS_LONG[goal.month]}</small><small>${short(h, goal.monthSum)} / ${short(h, up(h, goal.monthNeed))}</small></span>${bar(goal.monthNeed ? goal.monthSum / goal.monthNeed : 1)}`}
      <span><small>${goal.year}</small><small>${short(h, goal.total)} / ${short(h, goal.target)}</small></span>${bar(goal.total / goal.target)}</div>`;
  } else {
    const times = month || p.freq === 'weekly'; // the number of times and the amount per time are two different things
    if (p.freq === 'weekly') lines.push(tr`${L.weekCount(h, n)} of ${p.per_week} ${n === t ? tr('this week') : tr('that week')}`);
    if (month) lines.push(tr`${month.count} of ${month.need} ${n === t ? tr('this month') : tr('that month')}`);
    if (h.type === 'check') { if (p.freq !== 'weekly' && !month) lines.push(done ? tr('Done') : tr('To do')); }
    else lines.push(`${done ? icon('check') : ''}${times ? (n === t ? tr('Today: ') : tr('That day: ')) : ''}<span ${running ? 'data-live="value"' : ''}>${num(h.type === 'time' ? Math.floor(e.value + .01) : e.value)}</span> / ${num(p.target)} ${esc(h.unit)}`);
    bars = bar(L.progress(h, n));
  }
  if (e.skipped) lines.splice(0, 9, tr('Skipped'));
  else if (p.freq === 'days' && !L.isDue(h, n)) lines[0] = tr('Day off') + (e.value ? ' · ' + lines[0] : '');
  if (running) lines.push('<b data-live="clock"></b>');
  return `<article class="tile ${done ? 'done' : ''} ${e.skipped ? 'skipped' : ''}" data-key="t${h.id}" style="--hc:${h.color};--ink:${inkOn(h.color)}">
    <div class="row"><span class="emoji" aria-hidden="true">${esc(h.icon)}</span><span class="grow"></span><span class="btns">${btn}</span></div>
    <a class="name" href="#statistics/${h.id}">${esc(h.name)}</a>
    <div class="info">${lines.map(l => `<p>${l}</p>`).join('')}</div>${strip(h, n)}${bars}</article>`;
}
/** The required amount rounded up: whole units and minutes, fractions only for small goals (e.g. km). */
export const up = (h, v) => { const f = v >= 20 || h.type === 'time' ? 1 : 10; return Math.max(0, Math.ceil(v * f - 1e-6)) / f; };
const short = (h, v) => h.type === 'time' ? (v >= 600 ? num(v / 60, 0) + ' h' : esc(minutes(v))) : num(v, 1);

// ---------- habit details for a given day ----------

export function openHabit(id) {
  const h = habit(id), n = selected;
  if (!h) return;
  setTrackDay(n);
  if (L.isTracked(h)) return trackSheet(h, n);
  const p = L.planOn(h, n), e = L.entry(h, n), goal = L.goalInfo(h, n), st = L.streaks(h, today());
  const unit = PERIODS[st.kind];
  sheet(`${sheetHead(`${esc(h.icon)} ${esc(h.name)}`)}
    <p class="muted">${esc(longDate(n))}${goal ? '' : ` · ${p.freq === 'weekly' || p.freq === 'monthly' ? tr('each time') : tr('goal')}: ${h.type === 'check' ? tr('do it') : esc(amount(h, p.target))}`}</p>
    ${h.type === 'check' ? `<button class="btn wide ${e.value ? '' : 'primary'}" data-act="toggle" data-h="${h.id}" data-reopen="1">${e.value ? tr('Undo') : tr('Mark as done')}</button>` : `
      <div class="stepper"><button class="round" data-act="add" data-h="${h.id}" data-sign="-1" data-reopen="1" aria-label="${tr`Subtract ${num(h.step)}`}">${icon('minus')}</button>
        <label><input type="number" inputmode="decimal" min="0" step="any" value="${Math.round(e.value * 100) / 100}" data-act-change="set" data-h="${h.id}" aria-label="${tr('Value')}"><span>${esc(h.unit)}</span></label>
        <button class="round" data-act="add" data-h="${h.id}" data-reopen="1" aria-label="${tr`Add ${num(h.step)}`}">${icon('plus')}</button></div>
      ${h.type === 'time' && n === today() ? `<button class="btn primary wide" data-act="timer-start" data-h="${h.id}">${tr`${icon('play')} Start timer`}</button>` : ''}`}
    <div id="progress">${progressBox(h, n)}</div>
    <div class="facts"><span>${tr`Streak: <b>${st.cur} ${plural(st.cur, ...unit)}</b></span><span>Record: <b>${st.best} ${plural(st.best, ...unit)}`}</b></span></div>
    ${h.type === 'check' ? '' : `<h3>${tr('Entries')}</h3><div id="log">${dayList(h, n)}</div>`}
    <div class="actions">${h.type === 'check' ? '' : `<button class="btn" data-act="event-form" data-h="${h.id}">${tr('Other time or amount')}</button>`}${goal ? '' : `<button class="btn" data-act="skip" data-h="${h.id}">${e.skipped ? tr("Don't skip") : tr('Skip this day')}</button>`}</div>
    ${goal ? '' : tr('<p class="hint">A skipped day doesn\'t break your streak or lower your score.</p>')}`, 'small');
}
/** Progress of the yearly or monthly goal in the habit sheet. */
function progressBox(h, n) {
  const goal = L.goalInfo(h, n), month = L.planOn(h, n)?.freq === 'monthly' && L.monthInfo(h, n, today());
  if (goal) return goalBox(h, goal);
  return month ? `<div class="goalbox" style="--hc:${h.color}"><div><span>${tr`${MONTHS_LONG[L.monthOf(n)]}: goal ${month.need} ${plural(month.need, 'time', 'times')}</span><b>${month.count}`}</b></div>${bar(month.need ? month.count / month.need : 1)}</div>` : '';
}
const dayList = (h, n) => logList(h, L.dayLog(h, state.sessions, n, n), true);
export const sheetHead = t => `<div class="sheethead"><h2 id="sheet-title">${t}</h2><button class="round" data-act="close" aria-label="${tr('Close')}">${icon('close')}</button></div>`;

/** Ends a sentence with a full stop, unless the unit already has one, e.g. "reps." */
const dotted = s => s.endsWith('.') ? s : s + '.';

/** brief = without the sentence about being ahead or behind, because the statistics show it separately. */
export function goalBox(h, g, brief = false) {
  const a = v => esc(amount(h, up(h, v))), now = g.day === today(), text = [];
  const over = Math.round((g.total - g.target) * 10) / 10;
  if (g.done) text.push(over > 0 ? tr`Goal reached, <b>${esc(amount(h, over))} over the goal</b> (${num(Math.floor(g.total / g.target * 100 + 1e-6))}%).` : tr('Goal reached, exactly 100%.'));
  else {
    const last = g.month === 11, need = g.monthNeed - g.monthSum, part = need / g.left;
    const perDay = part > 1 && Number.isInteger(h.step) ? Math.ceil(part - 1e-6) : up(h, part);
    if (g.monthDone) text.push(`${now ? tr("This month's target is done") : tr("This month's target was done")}.`, dotted(tr`${a(g.target - g.total)} left to reach the yearly goal`));
    else if (now) {
      text.push(dotted(tr`${a(need)} left to reach ${last ? tr('the goal') : tr("this month's target")}`),
        g.left > 1 ? dotted(tr`${g.left} ${plural(g.left, 'day', 'days')} ${plural(g.left, 'left', 'left')} including today, so about ${esc(amount(h, perDay))} a day`) : tr`This is the last day of the ${last ? tr('year') : tr('month|of')}.`);
    }
    if (!brief) {
      const plan = L.fairPlan(g, now), diff = Math.round(g.total - plan), part = plan ? Math.abs(g.total / plan - 1) * 100 : 0, share = num(part, part < 10 ? 1 : 0);
      text.push(diff ? tr`${now ? tr('You are') : tr('That day you were')} <b>${esc(amount(h, Math.abs(diff)))} ${diff > 0 ? tr('above') : tr('below')} plan</b>, ${diff > 0 ? tr`${share}% ahead` : tr`${share}% behind`}.` : tr("You're exactly on plan."));
    }
  }
  return `<div class="goalbox" style="--hc:${h.color}">
    ${g.single ? '' : `<div><span>${tr`${MONTHS_LONG[g.month]}: target ${a(g.monthNeed)}</span><b>${esc(amount(h, g.monthSum))}`}</b></div>${bar(g.monthNeed ? g.monthSum / g.monthNeed : 1)}`}
    <div><span>${tr`${g.year}: goal ${esc(amount(h, g.target))}</span><b>${esc(amount(h, g.total))}`}</b></div>${bar(g.total / g.target, over > 0 ? g.target / g.total : 0)}
    ${text.length ? `<p>${text.join(' ')}</p>` : ''}</div>`;
}

// ---------- timer ----------

const elapsed = () => state.timer ? Math.max(0, (Date.now() - state.timer.started) / 1000) : 0;

function timerBar() {
  const h = state.timer && habit(state.timer.h);
  if (!h) return '';
  return `<aside class="timerbar" style="--hc:${h.color};--ink:${inkOn(h.color)}" aria-label="${tr('Running timer')}">
    <button class="name" data-act="timer-open"><span class="emoji">${esc(h.icon)}</span><span>${esc(h.name)}</span><b data-live="clock"></b></button>
    <button class="tick on" data-act="timer-stop" aria-label="${tr('Stop and save')}">${icon('stop')}</button></aside>`;
}

/** Session goal in minutes: the daily goal or today's share of the yearly goal. */
function timerGoal(h, n) {
  const g = L.goalInfo(h, n), p = L.planOn(h, n);
  return g ? up(h, g.dayNeed) : p?.target || 0;
}

function openTimer() {
  const h = state.timer && habit(state.timer.h);
  if (!h) return openTimerPicker();
  sheet(`${sheetHead(`${esc(h.icon)} ${esc(h.name)}`)}
    <div class="timer" style="--hc:${h.color};--ink:${inkOn(h.color)}">${ring(0, 240, 14, '<b data-live="clock"></b><small data-live="left"></small>', 'data-live="ring"')}
    <button class="btn accent wide" data-act="timer-stop">${tr`${icon('stop')} Stop and save`}</button>
    <button class="btn plain" data-act="timer-cancel">${tr('Discard without saving')}</button></div>
    <p class="hint">${tr('You can close the app. The time keeps counting and will be correct when you come back.')}</p>`, 'small');
  tick();
}

function openTimerPicker() {
  const list = active().filter(h => h.type === 'time' && L.planOn(h, today()));
  if (list.length === 1) return startTimer(list[0].id);
  sheet(`${sheetHead(tr('Start timer'))}${list.length ? `<div class="picker">${list.map(h => `<button class="btn wide" data-act="timer-start" data-h="${h.id}"><span class="emoji">${esc(h.icon)}</span> ${esc(h.name)}</button>`).join('')}</div>`
    : tr('<p>The timer works for habits measured in minutes. Add one, e.g. reading.</p><button class="btn primary wide" data-act="new">New habit</button>')}`, 'small');
}

function startTimer(id) {
  const now = Date.now(), ops = [];
  selected = today();
  if (state.timer?.h === id) return openTimer();
  if (state.timer) {
    const t = state.timer;
    ops.push(stopOp(t, elapsed()));
    toast(tr`Saved the previous timer: ${habit(t.h).name}, ${clock(elapsed())}`);
  }
  audio ??= new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  tickPrev = null;
  push(...ops, { t: 'timer.start', h: id, day: L.ds(today()), started: now });
  openTimer();
}

const stopOp = (t, sec) => ({ t: 'timer.stop', h: t.h, day: t.day, started: t.started, seconds: Math.min(86400, Math.round(sec)) });

function stopTimer(sec = elapsed()) {
  const t = state.timer;
  if (!t) return;
  const h = habit(t.h);
  push(stopOp(t, sec));
  closeSheet();
  toast(tr`${h.name}: saved ${sec < 60 ? Math.round(sec) + ' s' : minutes(sec / 60)}`, () => push({ t: 'session.delete', h: t.h, started: t.started }));
}

function askLongTimer() {
  const min = Math.round(elapsed() / 60);
  sheet(`${sheetHead(tr('How much to save?'))}<p>${tr`The timer ran for ${minutes(min)}. If it was started by mistake, correct the time.`}</p>
    <form class="form" data-form="long"><label>${tr('Minutes')}<input name="min" type="number" inputmode="numeric" min="0" max="1440" value="${Math.min(1440, min)}" required></label><button class="btn primary wide">${tr('Save')}</button></form>`, 'small');
}

function beep() {
  if (state.prefs.sound && audio) {
    [0, .25, .5].forEach((d, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + d;
      o.frequency.value = [660, 880, 1100][i];
      g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.3, at + .02); g.gain.exponentialRampToValueAtTime(.0001, at + .22);
      o.connect(g).connect(audio.destination); o.start(at); o.stop(at + .24);
    });
  }
  navigator.vibrate?.([200, 100, 200]);
}

function tick() {
  const t = state.timer, h = t && habit(t.h);
  clearTimeout(alarm);
  if (!h) { wakeLock?.release().catch(() => {}); wakeLock = null; return; }
  const n = L.dn(t.day), sec = elapsed(), goal = timerGoal(h, n) * 60, total = L.entry(h, n).value * 60 + sec;
  const live = { clock: clock(sec), value: num(Math.floor(total / 60)), left: goal > total ? tr`${clock(Math.ceil(goal - total))} to goal` : goal ? tr('goal reached') : '' };
  document.querySelectorAll('[data-live]').forEach(el => {
    if (el.dataset.live === 'ring') {
      const c = el.querySelector('.val'), len = +c.getAttribute('stroke-dasharray');
      c.setAttribute('stroke-dashoffset', len * (1 - Math.min(1, goal ? total / goal : 1)));
      c.setAttribute('opacity', 1);
    } else if (el.textContent !== live[el.dataset.live]) el.textContent = live[el.dataset.live];
  });
  if (tickPrev?.started === t.started && goal && tickPrev.total < goal && total >= goal) {
    beep();
    toast(tr`${h.name}: goal reached`);
    if (document.hidden && state.prefs.notify && window.Notification?.permission === 'granted') {
      navigator.serviceWorker?.ready.then(r => r.showNotification(`${h.icon} ${h.name}`, { body: tr('Goal reached. The timer keeps running.'), icon: 'img/icon-192.png', tag: 'timer' }));
    }
  }
  tickPrev = { started: t.started, total };
  if (state.prefs.wake && !wakeLock && !document.hidden && $('#sheet').open && $('.timer')) {
    navigator.wakeLock?.request('screen').then(l => { wakeLock = l; l.addEventListener('release', () => { wakeLock = null; }); }).catch(() => {});
  }
  alarm = setTimeout(tick, 1000 - (sec * 1000) % 1000 + 5);
}

// ---------- habit list ----------

export function planText(h, n = today()) {
  if (h.type === 'bad') return tr('bad habit, entries with time');
  if (h.type === 'tally') return tr('just counting, no goal');
  if (h.type === 'run') return tr('long timer');
  const p = L.planOn(h, n) || h.plans.findLast(x => x.active) || h.plans[0];
  const goal = h.type === 'check' ? '' : amount(h, p.target);
  const when = {
    daily: tr('every day'), weekly: tr`${p.per_week} ${plural(p.per_week, 'time', 'times')} a week`,
    monthly: tr`${p.per_week} ${plural(p.per_week, 'time', 'times')} a month`,
    days: DAYS.filter((_, i) => p.days >> i & 1).join(', '), yearly: tr`in ${L.yearOf(p.fromN)}`,
  }[p.freq];
  return [goal, when].filter(Boolean).join(p.freq === 'yearly' ? ' ' : ' · ');
}

function habitsView() {
  const list = active(), arch = state.habits.filter(h => h.archived), t = today();
  if (!state.habits.length) return templatesView();
  const row = (h, i) => `<li data-key="h${h.id}" style="--hc:${h.color}"><span class="emoji">${esc(h.icon)}</span>
    <a class="grow" href="#statistics/${h.id}"><b>${esc(h.name)}</b><small>${esc(planText(h))}${h.start > t ? ` ${tr`· starts ${date(h.start)}`}` : !h.archived && !L.planOn(h, t) ? tr(' · ended') : ''}</small></a>
    ${h.archived ? `<button class="btn" data-act="restore" data-h="${h.id}">${tr('Restore')}</button><button class="btn danger" data-act="delete" data-h="${h.id}">${tr('Delete')}</button>` : `
    <label class="switch onmain"><small>${tr('On main screen')}</small><input type="checkbox" role="switch" data-act-change="hide" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: show on the main screen`}" ${h.hidden ? '' : 'checked'}></label>
    <button class="round" data-act="move" data-h="${h.id}" data-d="-1" aria-label="${tr`${esc(h.name)}: move up`}" ${i ? '' : 'disabled'}>${icon('up')}</button>
    <button class="round" data-act="move" data-h="${h.id}" data-d="1" aria-label="${tr`${esc(h.name)}: move down`}" ${i < list.length - 1 ? '' : 'disabled'}>${icon('down')}</button>
    <button class="round" data-act="edit" data-h="${h.id}" aria-label="${tr`${esc(h.name)}: edit`}">${icon('edit')}</button>`}</li>`;
  return `<div class="title"><h1>${tr('Habits')}</h1><button class="btn primary addhabit" data-act="new">${tr`${icon('plus')}<span>New habit`}</span></button></div><ul class="list card active">${list.map(row).join('') || tr('<li class="muted">No active habits.</li>')}</ul>
    ${arch.length ? `<h2>${tr('Archive')}</h2><ul class="list card">${arch.map(row).join('')}</ul>` : ''}`;
}

// ---------- settings ----------

function settingsView() {
  const p = state.prefs, standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad/i.test(navigator.userAgent);
  const sw = (k, name, hint) => `<label class="switch"><span>${name}<small>${hint}</small></span><input type="checkbox" role="switch" data-act-change="pref" data-k="${k}" ${p[k] ? 'checked' : ''}></label>`;
  return `<h1>${tr('Settings')}</h1><div class="cols">
  ${standalone ? '' : `<section class="card"><h2>${tr('On your phone and computer')}</h2>${installPrompt ? tr('<p>Add the app as an icon. It opens without the browser bar and works offline too.</p><button class="btn primary" data-act="install">Install</button>')
    : ios ? tr('<p>In Safari tap the Share button, then “Add to Home Screen”.</p>') : tr('<p>In the browser menu choose “Install app” or “Add to Home screen”.</p>')}</section>`}
  <section class="card"><h2>${tr('iPhone widget')}</h2><p>${tr('A Home Screen tile with a “+” button. It adds an entry without opening the app.')}</p>
    <button class="btn" data-act="widget">${tr('Set up widget')}</button></section>
  <section class="card"><h2>${tr('Public dashboards')}</h2><p>${tr('Show chosen habits to someone with a link. They can only look, and you can turn the link off at any time.')}</p>
    <button class="btn" data-act="shares">${tr('Manage dashboards')}</button></section>
  <section class="card"><h2>${tr('Day and timer')}</h2>
    <label class="switch"><span>Język / Language<small>${tr('On all devices')}</small></span><select data-act-change="pref" data-k="lang">${[['pl', 'Polski'], ['en', 'English']].map(([k, n]) => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="switch"><span>${tr('Look')}<small>${tr('On all devices')}</small></span><select data-act-change="pref" data-k="design">${[['classic', tr('Classic')], ['technical', tr('Technical')]].map(([k, n]) => `<option value="${k}" ${k === (p.design || 'classic') ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="switch"><span>${tr('A new day starts at<small>For people who finish their day after midnight')}</small></span><select data-act-change="pref" data-k="day_start">${[0, 1, 2, 3, 4, 5, 6].map(i => `<option value="${i}" ${i === p.day_start ? 'selected' : ''}>${String(i).padStart(2, '0')}:00</option>`).join('')}</select></label>
    ${sw('sound', tr('Sound when the goal is reached'), tr('While the timer is open'))}${sw('wake', tr('Keep the screen on'), tr('While the big timer is visible'))}${sw('notify', tr('Goal notification'), tr('The phone may delay or block it when it puts the app to sleep'))}</section>
  <section class="card"><h2>${tr('Data')}</h2><p>${tr('The JSON backup contains everything and can be loaded back. The CSV opens in Excel.')}</p>
    <div class="actions"><a class="btn" href="api.php?a=export" download>${tr('Download backup')}</a><a class="btn" href="api.php?a=csv" download>${tr`Download CSV</a>${state.habits.some(h => L.isTracked(h) || h.events.length) ? `<a class="btn" href="api.php?a=csv_events&amp;tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}" download>${tr('CSV of entries with time')}</a>` : ''}`}<label class="btn">${tr('Load backup')}<input type="file" accept=".json,application/json" data-act-change="import" class="sr"></label></div></section>
  <section class="card"><h2>${tr('Security')}</h2><form class="form" data-form="password"><input type="text" value="habits" autocomplete="username" hidden>
    <label>${tr('Current password')}<input name="old" type="password" required autocomplete="current-password"></label><label>${tr('New password (min. 10 characters)')}<input name="new" type="password" minlength="10" required autocomplete="new-password"></label>
    <button class="btn">${tr('Change password')}</button><p class="hint">${tr('Changing the password or logging out other devices also turns the widget off.')}</p></form>
    <div class="actions"><button class="btn" data-act="logout-others">${tr('Log out other devices')}</button><button class="btn danger" data-act="logout">${tr('Log out')}</button></div></section>
  ${visitsCard()}</div>`;
}

/** The widget runs in the free Scriptable app, because iOS doesn't let websites have their own widgets. */
function widgetSheet(active, script = '') {
  sheet(`${sheetHead(tr('iPhone widget'))}<p class="muted">${tr('Do this on your phone. You need iOS 17 or later.')}</p>
    <ol class="steps"><li>${tr('Install the free app')} <a href="https://apps.apple.com/app/id1405459188" target="_blank" rel="noopener">Scriptable</a>.</li>
      <li>${script ? `<button class="btn primary" data-act="widget-copy">${tr('Copy script')}</button><textarea id="widget-script" readonly rows="4" aria-label="${tr('Widget script')}">${esc(script)}</textarea>`
    : `<button class="btn primary" data-act="widget-new">${tr('Create script')}</button>${active ? tr('<small>The widget is already set up. A new script turns the old one off.</small>') : ''}`}</li>
      <li>${tr('In Scriptable tap “+”, paste the script and name it “Habits”.')}</li>
      <li>${tr('Add a Scriptable widget to the Home Screen. Press and hold it, choose edit and set “Script” to “Habits”.')}</li>
      <li>${tr`In “Parameter” type the habit's name, e.g. “${esc(sampleName())}”. You can list several, separated by commas: a small widget fits 1, a medium one 4, a large one 8. Leave it empty to show the first habits from the main screen.`}</li></ol>
    <p class="hint">${tr("The script contains a key that can only show today's status and add entries. Don't send it to anyone.")}</p>
    ${active || script ? tr('<button class="btn plain danger" data-act="widget-off">Turn widget off</button>') : ''}`);
}
const sampleName = () => (active().find(h => !h.hidden && h.type !== 'run') || { name: tr('Water') }).name;

// ---------- actions ----------

export function ask(title, text, label, fn) {
  sheet(`${sheetHead(esc(title))}<p>${esc(text)}</p><div class="actions"><button class="btn" data-act="close">${tr('Cancel')}</button><button class="btn danger" id="ask-ok">${esc(label)}</button></div>`, 'small');
  $('#ask-ok').onclick = async e => { e.target.disabled = true; if (await attempt(fn)) closeSheet(); else e.target.disabled = false; };
}
export async function attempt(fn) {
  try { await fn(); return true; } catch (e) { toast(e.status || e.name === 'Error' ? e.message : tr('No connection. Try again.')); return false; }
}
const day = () => L.ds(selected);
/** Time of the entry; two entries of one habit can't share the same millisecond. */
const stampFor = h => { let at = Date.now(); while (h.events.some(e => e.at === at)) at++; return at; };
const again = (el, id) => { if (el.dataset.reopen) { const act = el.dataset.act, sign = el.dataset.sign; openHabit(id); $(`#sheet [data-act="${act}"]${sign ? '[data-sign]' : ':not([data-sign])'}`)?.focus(); } };

const actions = {
  ...statsActions, ...editorActions, ...trackActions, ...shareActions,
  reveal: () => { revealed = !revealed; render(); },
  retry: () => { state.online = true; state.error = null; render(); sync(); },
  new: () => openEditor(),
  edit: el => openEditor(habit(el.dataset.h)),
  close: () => closeSheet(),
  day: el => { selected = +el.dataset.day; if (route()[0] !== 'today') { home = null; location.hash = 'today'; } render(); },
  calendar: el => toggleCalendar(el),
  'pick-day': () => {
    const d = sheet(`${sheetHead(tr('Pick a day'))}<div class="calendar"></div>`, 'small');
    calendar($('.calendar', d), { view: selected, selected, min: L.dn('2000-01-01'), max: today(), pick: n => { selected = n; closeSheet(); render(); } });
  },
  week: el => { selected = Math.min(today(), selected + +el.dataset.d); render(); },
  'event-form': el => { setTrackDay(selected); trackActions['event-form'](el); },
  open: el => openHabit(+el.dataset.h),
  toggle: el => {
    const h = habit(el.dataset.h), e = L.entry(h, selected);
    push({ t: 'entry.set', h: h.id, day: day(), value: e.value && !e.skipped ? 0 : 1 });
    again(el, h.id);
  },
  add: el => {
    const h = habit(el.dataset.h), before = L.entry(h, selected).value, wasDone = L.isDone(h, selected);
    const delta = Math.max(-before, h.step * (+el.dataset.sign || 1)), d = day();
    if (!delta) return;
    const at = delta > 0 ? stampFor(h) : undefined; // minus trims the newest entries
    push({ t: 'entry.add', h: h.id, day: d, delta, at });
    if (!el.dataset.reopen) toast(`${h.name}: +${amount(h, h.step)}${!wasDone && L.isDone(habit(h.id), selected) ? tr(', goal reached') : ''}`, () => push({ t: 'event.delete', h: h.id, at }));
    again(el, h.id);
  },
  skip: el => {
    const h = habit(el.dataset.h), e = L.entry(h, selected);
    push({ t: 'entry.set', h: h.id, day: day(), value: e.value, skipped: !e.skipped });
    closeSheet();
  },
  'timer-start': el => startTimer(+el.dataset.h),
  'timer-stop': () => elapsed() > 3 * 3600 ? askLongTimer() : stopTimer(),
  'timer-open': () => openTimer(),
  'timer-cancel': () => { const t = state.timer; closeSheet(); if (t) { push(stopOp(t, 0)); toast(tr('Timer discarded')); } },
  move: async el => {
    const ids = active().map(h => h.id), i = ids.indexOf(+el.dataset.h), j = i + +el.dataset.d;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await attempt(() => pushOnline({ t: 'habit.order', ids: [...ids, ...state.habits.filter(h => h.archived).map(h => h.id)] }));
  },
  restore: el => attempt(() => pushOnline({ t: 'habit.restore', h: +el.dataset.h, day: L.ds(today()) })),
  delete: el => {
    const h = habit(el.dataset.h);
    ask(tr`Delete ${h.name}?`, tr("All entries and statistics of this habit will be deleted too. This can't be undone."), tr('Delete forever'), () => pushOnline({ t: 'habit.delete', h: h.id }));
  },
  install: async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; render(); },
  widget: () => attempt(async () => widgetSheet((await api('widget_state')).active)),
  'widget-new': el => attempt(async () => {
    el.disabled = true;
    try {
      const source = await (await fetch('js/widget.js')).text(), { key } = await api('widget_new');
      widgetSheet(true, source.replace('__URL__', new URL('./', location).href.split('#')[0]).replace('__KEY__', key).replace('__LANG__', LANG));
    } finally { el.disabled = false; }
  }),
  'widget-copy': async () => {
    const t = $('#widget-script');
    try { await navigator.clipboard.writeText(t.value); toast(tr('Script copied')); } catch { t.select(); toast(tr('The script is selected. Copy it manually.')); }
  },
  'widget-off': () => attempt(async () => { await api('widget_off'); closeSheet(); toast(tr('Widget turned off')); }),
  'logout-others': () => attempt(async () => { await api('logout_others'); toast(tr('Other devices logged out')); }),
  logout: async () => {
    const out = async () => { await api('logout'); wipe(); state.need = 'login'; state.loaded = false; render(); };
    if (pending() && !await sync()) ask(tr('Log out?'), tr("Some changes haven't been sent yet and will be lost."), tr('Log out anyway'), out);
    else attempt(out);
  },
};

const changes = {
  set: el => {
    const v = parseFloat(el.value.replace(',', '.'));
    if (!(v >= 0 && v < 1e7)) return;
    const h = habit(el.dataset.h), delta = Math.round((v - L.entry(h, selected).value) * 100) / 100;
    if (delta >= .01) push({ t: 'entry.add', h: h.id, day: day(), delta, at: stampFor(h) });
    else push({ t: 'entry.set', h: h.id, day: day(), value: Math.round(v * 100) / 100 });
    morph($('#log'), dayList(habit(h.id), selected));
    morph($('#progress'), progressBox(habit(h.id), selected));
  },
  hide: el => push({ t: 'habit.hide', h: +el.dataset.h, hidden: !el.checked }),
  pref: async el => {
    const k = el.dataset.k, v = k === 'day_start' ? +el.value : k === 'lang' || k === 'design' ? el.value : el.checked;
    if (k === 'notify' && v && await window.Notification?.requestPermission() !== 'granted') {
      el.checked = false;
      return toast(tr("The browser didn't allow notifications"));
    }
    const sent = push({ t: 'prefs', prefs: { ...state.prefs, [k]: v } });
    if (k === 'lang') { await sent; setLang(v); }
  },
  import: async el => {
    const file = el.files[0];
    el.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { return toast(tr('This is not a backup file')); }
    ask(tr('Load backup?'), tr`The backup from ${data.exported ? moment(new Date(data.exported).getTime()) : tr('an unknown date')} will replace all current habits and entries. Public dashboards will be turned off.`, tr('Replace data'), async () => { await api('import', data); await fresh(); toast(tr('Backup loaded')); });
  },
};

// A press and its release must both be on the backdrop: selecting text in a field and letting go outside the sheet must not close it.
// The sheet's own padding has the same target as the backdrop, hence the coordinates.
const onBackdrop = e => {
  if (e.target.id !== 'sheet') return false;
  const r = e.target.getBoundingClientRect();
  return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
};
let pressedBackdrop = false;
document.addEventListener('pointerdown', e => { pressedBackdrop = onBackdrop(e); }, true);
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) actions[el.dataset.act]?.(el, e);
  if (pressedBackdrop && onBackdrop(e)) closeSheet();
});
document.addEventListener('change', e => { const a = e.target.dataset.actChange; if (a) (changes[a] || actions[a])?.(e.target); });
document.addEventListener('submit', async e => {
  const f = e.target, v = Object.fromEntries(new FormData(f));
  if (f.id === 'login') {
    e.preventDefault();
    const err = $('.error', f), b = $('button', f);
    b.disabled = true;
    try { await api('login', { password: v.password }); state.need = null; await sync(); }
    catch (x) { err.textContent = x.status ? x.message : tr("Can't reach the server."); err.hidden = false; }
    b.disabled = false;
  }
  if (['event', 'run', 'stop'].includes(f.dataset.form)) { e.preventDefault(); trackSubmit(f, v, e.submitter); }
  if (f.dataset.form === 'share') { e.preventDefault(); shareSubmit(f, e.submitter || $('.primary', f)); }
  if (f.dataset.form === 'long') { e.preventDefault(); stopTimer(v.min * 60); }
  if (f.dataset.form === 'password') { e.preventDefault(); if (await attempt(() => api('password', v))) { f.reset(); toast(tr('Password changed')); } }
});
$('#sheet').addEventListener('close', () => { $('#sheet').innerHTML = ''; placeToast(); wakeLock?.release().catch(() => {}); });

const openFromHash = () => { if (!GUEST && location.hash === '#timer' && state.loaded && !state.need) { history.replaceState(null, '', '#today'); render(); openTimer(); return true; } };
window.addEventListener('scroll', () => { if (route()[0] === 'today' && shown === 'today') homeY = scrollY; }, { passive: true });
window.addEventListener('hashchange', () => {
  const [view, arg] = route(), from = shown;
  shown = view;
  if (openFromHash()) { home = null; return; }
  if (view === 'statistics' && from === 'today') home = arg ? homeY : null;
  if (view === 'statistics' && arg && home === null) selected = today();
  const y = view === 'today' && home || 0;
  if (view !== 'statistics') home = null;
  render();
  scrollTo(0, y);
});
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (route()[0] === 'settings') render(); });
window.addEventListener('online', () => sync());
window.addEventListener('resize', () => { if (GUEST || route()[0] === 'statistics') render(); });
document.addEventListener('visibilitychange', () => { if (GUEST) { if (!document.hidden) sync(); } else if (document.hidden) { revealed = false; if (state.loaded && !state.need) render(); } else { newDay(); look(true); sync(); checkUpdate(); } });
// a window covered by another program doesn't always report being hidden
if (!GUEST) for (const type of ['focus', 'pointerdown']) window.addEventListener(type, () => look(true));
setInterval(tickDurations, 1000);
tickClock();
// a guest checks once a minute; after an error page only coming back to the tab or a reload checks again
if (GUEST) setInterval(() => { if (!document.hidden && !state.need) sync(); }, 60000);
// the ranking position and the bars change on their own as time passes
setInterval(() => { if (!document.hidden && state.loaded && !state.need && ['today', 'statistics'].includes(route()[0]) && active().some(L.isTracked)) render(); }, 60000);
let syncing = false; // fetch changes from other devices every 15 s while the app is on screen
if (!GUEST) setInterval(() => { newDay(); look(); if (!document.hidden && !state.need && !syncing) { syncing = true; sync().finally(() => { syncing = false; }); } }, 15000);

function newDay() {
  const t = today();
  if (t === lastToday) return;
  if (selected === lastToday || selected > t) selected = t;
  lastToday = t;
  render();
}

// language changed on another device; an open sheet has to be closed first, so that typing isn't interrupted
const followLang = () => { if (state.loaded && !state.need && !$('#sheet').open) setLang(state.prefs.lang); };
const followDesign = () => { if (state.loaded && !state.need) setDesign(state.prefs.design); };
listen(GUEST ? () => { followDesign(); render(); } : () => { followDesign(); newDay(); render(); look(); followLang(); }, (id, msg) => toast(msg));
initTooltip();
followDesign();
shown = route()[0];
if (!openFromHash()) render();
if (!GUEST) look();
sync().then(() => openFromHash());

// A new version turns itself on; if a sheet is open, it waits until it is closed, so that typing isn't interrupted.
let checkUpdate = () => {};
if (!GUEST && 'serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller, dialog = $('#sheet');
  navigator.serviceWorker.register('sw.php', { scope: './' }).then(r => { checkUpdate = () => r.update().catch(() => {}); }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    if (dialog.open) dialog.addEventListener('close', () => location.reload(), { once: true });
    else location.reload();
  });
}
