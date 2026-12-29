import { state, listen, sync, push, pushOnline, pending, api, wipe, fresh, habit } from './store.js';
import * as L from './logic.js';
import { $, esc, num, plural, minutes, amount, clock, date, longDate, moment, DAYS, DAYS_LONG, MONTHS_LONG, icon, ring, bar, inkOn, morph, toast, placeToast, sheet, closeSheet, initTooltip, tickDurations } from './ui.js';
import { statsView, heatmap, ranking, statsActions } from './stats.js';
import { trackTile, trackSheet, trackSubmit, trackActions, setTrackDay, logList } from './track.js';
import { calendar, toggleCalendar } from './dates.js';
import { look, visitsCard } from './visits.js';
import { openEditor, templatesView, editorActions } from './editor.js';

const app = $('#app');
export const today = () => L.todayNumber(state.prefs.day_start);
let selected = today(), lastToday = selected, installPrompt = null, alarm = null, wakeLock = null, audio = null, tickPrev = null;
let revealed = false; // ukryte nawyki odsłonięte linkiem, do wyjścia z aplikacji
export const active = () => state.habits.filter(h => !h.archived);

const VIEWS = { dzis: ['Dziś', 'today'], nawyki: ['Nawyki', 'list'], statystyki: ['Statystyki', 'stats'], ustawienia: ['Ustawienia', 'settings'] };
const route = () => { const r = location.hash.slice(1).split('/'); return VIEWS[r[0]] ? r : ['dzis']; };

// ---------- szkielet ----------

export function render() {
  if (state.need === 'install') { location.replace('install.php'); return; }
  if (state.need === 'login') return renderLogin();
  if (!state.loaded) {
    morph(app, `<main class="auth"><h1>Habits</h1><p class="muted">${state.online && !state.error ? 'Wczytuję…' : esc(state.error || 'Brak połączenia z serwerem.')}</p>
      ${state.online && !state.error ? '' : '<button class="btn" data-act="retry">Spróbuj ponownie</button>'}</main>`);
    return;
  }
  const [view, arg] = route();
  const nav = Object.entries(VIEWS).map(([k, [name, ic]]) => `<a href="#${k}" ${k === view ? 'aria-current="page"' : ''}>${icon(ic)}<span>${name}</span></a>`).join('');
  const body = { dzis: todayView, nawyki: habitsView, statystyki: () => statsView(arg), ustawienia: settingsView }[view]();
  morph(app, `
    <header class="top">
      <a class="brand" href="#dzis"><img src="icons/icon-192.png" alt="" width="40" height="40"><b>Habits</b></a>
      <nav aria-label="Główna">${nav}</nav>
      <button class="btn primary new" data-act="new">${icon('plus')}<span>Nowy nawyk</span></button>
    </header>
    ${!state.failed ? '' : `<p class="offline" role="status">${icon('offline')} ${state.error ? esc(state.error) : 'Brak połączenia.'} ${!pending() ? 'Widzisz ostatnio pobrane dane.' : `${pending()} ${plural(pending(), 'zmiana czeka', 'zmiany czekają', 'zmian czeka')} na wysłanie.`}</p>`}
    <main data-key="${view}">${body}</main>
    ${timerBar()}`);
  const heat = $('.heat-scroll');
  if (heat && !heat.dataset.scrolled) { heat.scrollLeft = heat.scrollWidth; heat.dataset.scrolled = 1; }
  tick();
  const left = L.dayScore(active(), today()).left.length;
  (left ? navigator.setAppBadge?.(left) : navigator.clearAppBadge?.())?.catch(() => {});
}

function renderLogin() {
  if ($('#login')) return;
  morph(app, `<main class="auth"><img src="icons/icon-192.png" alt="" width="72" height="72"><h1>Habits</h1>
    <form id="login" class="form"><input type="text" name="username" value="habits" autocomplete="username" hidden>
      <label>Hasło<input name="password" type="password" required autocomplete="current-password" autofocus></label>
      <p class="error" role="alert" hidden></p><button class="btn primary">Zaloguj</button></form></main>`);
}

// ---------- dziś ----------

function todayView() {
  const t = today(), habits = active(), n = selected;
  if (!habits.length) return templatesView();
  const s = L.dayScore(habits, n), mon = L.monday(n);
  const week = [...Array(7)].map((_, i) => {
    const d = mon + i, score = d <= t ? L.dayScore(habits, d).score || 0 : 0;
    return `<button data-act="day" data-day="${d}" ${d === n ? 'aria-current="date"' : ''} ${d > t ? 'disabled' : ''} aria-label="${esc(longDate(d))}"><small>${DAYS[i]}</small>${ring(score, 44, 5, `<b>${L.utc(d).getUTCDate()}</b>`)}</button>`;
  }).join('');
  const title = n === t ? 'Dziś' : n === t - 1 ? 'Wczoraj' : DAYS_LONG[L.weekday(n)].replace(/^./, c => c.toUpperCase());
  const tiles = habits.filter(h => h.type === 'run' ? n === t : h.type === 'bad' ? n >= h.start || L.eventSum(h, n, n) > 0 : L.planOn(h, n));
  const hidden = tiles.filter(h => h.hidden), shown = tiles.filter(h => revealed || !h.hidden);
  const upcoming = habits.filter(h => h.start > t && !L.isTracked(h) && (revealed || !h.hidden));
  const names = s.left.filter(h => revealed || !h.hidden).map(h => h.name), secret = s.left.length - names.length;
  if (secret) names.push(`${secret} ${plural(secret, 'ukryty', 'ukryte', 'ukrytych')}`);
  const left = names.length > 1 ? names.slice(0, -1).join(', ') + ' i ' + names.at(-1) : names[0];
  return `
  <div class="dayhead">
    <div><button class="datepick" data-act="pick-day" aria-label="Wybierz dzień, teraz ${longDate(n)}">${esc(longDate(n))} ${icon('down')}</button><h1>${title}</h1></div>
    <div class="week"><button class="round" data-act="week" data-d="-7" aria-label="Poprzedni tydzień">${icon('left')}</button>${week}<button class="round" data-act="week" data-d="7" aria-label="Następny tydzień" ${mon + 7 > t ? 'disabled' : ''}>${icon('right')}</button></div>
  </div>
  <div class="dash">
    <section class="tiles" aria-label="Nawyki">${shown.map(h => tile(h, n)).join('') || (hidden.length ? '' : '<p class="muted">Tego dnia nie było żadnych nawyków.</p>')}
      ${hidden.length ? `<button class="btn plain reveal" data-act="reveal" aria-expanded="${revealed}">${revealed ? 'Schowaj ukryte' : `Pokaż wszystkie (+${hidden.length})`} ${icon(revealed ? 'up' : 'down')}</button>` : ''}
      ${upcoming.map(h => `<p class="soon">${esc(h.icon)} ${esc(h.name)}: start ${date(h.start)}</p>`).join('')}</section>
    <section class="card summary">${ring(s.score || 0, 162, 16, `<b>${s.total ? Math.round(s.score * 100) + '%' : '–'}</b>`)}
      <div><h2>${s.total ? `${s.done} z ${s.total} ${plural(s.total, 'zaliczony', 'zaliczone', 'zaliczonych')}` : 'Nic obowiązkowego'}</h2>
      <p>${left ? 'Zostało: ' + esc(left) + '.' : s.total ? 'Wszystko zrobione.' : 'Nawyki tygodniowe, miesięczne i roczne mają własne liczniki.'}</p></div></section>
    <section class="card rank">${ranking(habits.filter(h => revealed || !h.hidden), t)}</section>
    <section class="card heat">${heatmap(state.habits, t)}</section>
  </div>`;
}

function tile(h, n) {
  if (L.isTracked(h)) {
    const [btn, lines, bottom] = trackTile(h, n);
    return `<article class="tile" data-key="t${h.id}" style="--c:${h.color};--ink:${inkOn(h.color)}">
      <div class="row"><span class="emoji" aria-hidden="true">${esc(h.icon)}</span><span class="grow"></span>${btn}</div>
      <button class="name" data-act="open" data-h="${h.id}">${esc(h.name)}</button>${lines.map(l => `<p>${l}</p>`).join('')}${bottom}</article>`;
  }
  const p = L.planOn(h, n), e = L.entry(h, n), t = today(), done = L.isDone(h, n), goal = L.goalInfo(h, n);
  const month = p.freq === 'monthly' && L.monthInfo(h, n, t);
  const running = state.timer?.h === h.id && L.dn(state.timer.day) === n;
  const step = `<button class="pill" data-act="add" data-h="${h.id}" aria-label="${esc(h.name)}: dodaj ${esc(amount(h, h.step))}">+${num(h.step)}</button>`;
  let btn;
  if (h.type === 'check') {
    btn = `<button class="tick ${done ? 'on' : ''}" data-act="toggle" data-h="${h.id}" aria-pressed="${done}" aria-label="${esc(h.name)}: zrobione">${done ? icon('check') : ''}</button>`;
  } else if (h.type === 'time' && n === t) {
    btn = `<button class="tick play ${running ? 'on' : ''}" data-act="${running ? 'timer-stop' : 'timer-start'}" data-h="${h.id}" aria-label="${esc(h.name)}: ${running ? 'zatrzymaj' : 'włącz'} timer">${icon(running ? 'stop' : 'play')}</button>${step}`;
  } else {
    btn = (goal ? '' : ring(L.progress(h, n), 50, 6)) + step;
  }
  const lines = [];
  let bars;
  if (goal) {
    lines.push(`Dziś ${esc(amount(h, goal.today))}${goal.dayNeed > 0 ? ` z ${esc(amount(h, up(h, goal.dayNeed)))}` : ''}`);
    bars = `<div class="goal">
      ${goal.single ? '' : `<span><small>${MONTHS_LONG[goal.month]}</small><small>${short(h, goal.monthSum)} / ${short(h, up(h, goal.monthNeed))}</small></span>${bar(goal.monthNeed ? goal.monthSum / goal.monthNeed : 1)}`}
      <span><small>${goal.year}</small><small>${short(h, goal.total)} / ${short(h, goal.target)}</small></span>${bar(goal.total / goal.target)}</div>`;
  } else {
    const times = month || p.freq === 'weekly'; // liczba razy i ilość na jeden raz to dwie różne rzeczy
    if (p.freq === 'weekly') lines.push(`${L.weekCount(h, n)} z ${p.per_week} ${n === t ? 'w tym tygodniu' : 'w tygodniu'}`);
    if (month) lines.push(`${month.count} z ${month.need} ${n === t ? 'w tym miesiącu' : 'w miesiącu'}`);
    if (h.type === 'check') { if (p.freq !== 'weekly' && !month) lines.push(done ? 'Zrobione' : 'Do zrobienia'); }
    else lines.push(`${done ? icon('check') : ''}${times ? (n === t ? 'Dziś: ' : 'Tego dnia: ') : ''}<span ${running ? 'data-live="value"' : ''}>${num(h.type === 'time' ? Math.floor(e.value + .01) : e.value)}</span> / ${num(p.target)} ${esc(h.unit)}`);
    bars = bar(L.progress(h, n));
  }
  if (e.skipped) lines.splice(0, 9, 'Pominięte');
  else if (p.freq === 'days' && !L.isDue(h, n)) lines[0] = 'Dziś wolne' + (e.value ? ' · ' + lines[0] : '');
  if (running) lines.push('<b data-live="clock"></b>');
  return `<article class="tile ${done ? 'done' : ''} ${e.skipped ? 'skipped' : ''}" data-key="t${h.id}" style="--c:${h.color};--ink:${inkOn(h.color)}">
    <div class="row"><span class="emoji" aria-hidden="true">${esc(h.icon)}</span><span class="grow"></span>${btn}</div>
    <button class="name" data-act="open" data-h="${h.id}">${esc(h.name)}</button>
    ${lines.map(l => `<p>${l}</p>`).join('')}${bars}</article>`;
}
/** Wymóg zaokrąglany w górę: pełne sztuki i minuty, ułamki tylko dla małych celów (np. km). */
export const up = (h, v) => { const f = v >= 20 || h.type === 'time' ? 1 : 10; return Math.ceil(v * f - 1e-6) / f; };
const short = (h, v) => h.type === 'time' ? (v >= 600 ? num(v / 60, 0) + ' h' : esc(minutes(v))) : num(v, 1);

// ---------- szczegóły nawyku w danym dniu ----------

export function openHabit(id) {
  const h = habit(id), n = selected;
  if (!h) return;
  setTrackDay(n);
  if (L.isTracked(h)) return trackSheet(h, n);
  const p = L.planOn(h, n), e = L.entry(h, n), goal = L.goalInfo(h, n), st = L.streaks(h, today());
  const unit = { d: ['dzień', 'dni', 'dni'], w: ['tydzień', 'tygodnie', 'tygodni'], m: ['miesiąc', 'miesiące', 'miesięcy'] }[st.kind];
  sheet(`${sheetHead(`${esc(h.icon)} ${esc(h.name)}`)}
    <p class="muted">${esc(longDate(n))}${goal ? '' : ` · ${p.freq === 'weekly' || p.freq === 'monthly' ? 'na jeden raz' : 'cel'}: ${h.type === 'check' ? 'zrobić' : esc(amount(h, p.target))}`}</p>
    ${h.type === 'check' ? `<button class="btn wide ${e.value ? '' : 'primary'}" data-act="toggle" data-h="${h.id}" data-reopen="1">${e.value ? 'Cofnij zaliczenie' : 'Zaliczone'}</button>` : `
      <div class="stepper"><button class="round" data-act="add" data-h="${h.id}" data-sign="-1" data-reopen="1" aria-label="Odejmij ${num(h.step)}">${icon('minus')}</button>
        <label><input type="number" inputmode="decimal" min="0" step="any" value="${Math.round(e.value * 100) / 100}" data-act-change="set" data-h="${h.id}" aria-label="Wartość"><span>${esc(h.unit)}</span></label>
        <button class="round" data-act="add" data-h="${h.id}" data-reopen="1" aria-label="Dodaj ${num(h.step)}">${icon('plus')}</button></div>
      ${h.type === 'time' && n === today() ? `<button class="btn primary wide" data-act="timer-start" data-h="${h.id}">${icon('play')} Włącz timer</button>` : ''}`}
    <div id="progress">${progressBox(h, n)}</div>
    <div class="facts"><span>Seria: <b>${st.cur} ${plural(st.cur, ...unit)}</b></span><span>Rekord: <b>${st.best} ${plural(st.best, ...unit)}</b></span></div>
    ${h.type === 'check' ? '' : `<h3>Wpisy</h3><div id="log">${dayList(h, n)}</div>`}
    <div class="actions">${h.type === 'check' ? '' : `<button class="btn" data-act="event-form" data-h="${h.id}">Inna godzina lub ilość</button>`}${goal ? '' : `<button class="btn" data-act="skip" data-h="${h.id}">${e.skipped ? 'Nie pomijaj' : 'Pomiń ten dzień'}</button>`}
      <a class="btn" href="#statystyki/${h.id}" data-act="close">Statystyki</a><button class="btn" data-act="edit" data-h="${h.id}">Edytuj</button></div>
    ${goal ? '' : '<p class="hint">Pominięty dzień nie przerywa serii i nie obniża wyniku.</p>'}`, 'small');
}
/** Postęp celu rocznego albo miesięcznego w oknie nawyku. */
function progressBox(h, n) {
  const goal = L.goalInfo(h, n), month = L.planOn(h, n)?.freq === 'monthly' && L.monthInfo(h, n, today());
  if (goal) return goalBox(h, goal);
  return month ? `<div class="goalbox" style="--c:${h.color}"><div><span>${MONTHS_LONG[L.monthOf(n)]}: cel ${month.need} ${plural(month.need, 'raz', 'razy', 'razy')}</span><b>${month.count}</b></div>${bar(month.need ? month.count / month.need : 1)}</div>` : '';
}
const dayList = (h, n) => logList(h, L.dayLog(h, state.sessions, n, n), true);
export const sheetHead = t => `<div class="sheethead"><h2 id="sheet-title">${t}</h2><button class="round" data-act="close" aria-label="Zamknij">${icon('close')}</button></div>`;

/** Kończy zdanie kropką, ale nie po jednostce, która już ją ma, np. „powt.”. */
const dotted = s => s.endsWith('.') ? s : s + '.';

/** brief = bez zdania o zapasie, bo statystyki pokazują go osobno. */
export function goalBox(h, g, brief = false) {
  const a = v => esc(amount(h, up(h, v))), now = g.day === today(), text = [];
  const over = Math.round((g.total - g.target) * 10) / 10;
  if (g.done) text.push(over > 0 ? `Cel osiągnięty, <b>${esc(amount(h, over))} ponad cel</b> (${num(Math.floor(g.total / g.target * 100 + 1e-6))}%).` : 'Cel osiągnięty, równo 100%.');
  else {
    const last = g.month === 11, need = g.monthNeed - g.monthSum, part = need / g.left;
    const perDay = part > 1 && Number.isInteger(h.step) ? Math.ceil(part - 1e-6) : up(h, part);
    if (g.monthDone) text.push(`${now ? 'Wymóg na ten miesiąc zrobiony' : 'Wymóg na ten miesiąc był zrobiony'}.`, dotted(`Do celu rocznego brakuje ${a(g.target - g.total)}`));
    else if (now) {
      text.push(dotted(`Do ${last ? 'celu' : 'wymogu na ten miesiąc'} brakuje ${a(need)}`),
        g.left > 1 ? dotted(`${plural(g.left, 'Został', 'Zostały', 'Zostało')} ${g.left} ${plural(g.left, 'dzień', 'dni', 'dni')} razem z dzisiejszym, czyli ok. ${esc(amount(h, perDay))} dziennie`) : `To ostatni dzień ${last ? 'roku' : 'miesiąca'}.`);
    }
    if (!brief) {
      const plan = L.fairPlan(g, now), diff = Math.round(g.total - plan), part = plan ? Math.abs(g.total / plan - 1) * 100 : 0, share = num(part, part < 10 ? 1 : 0);
      text.push(diff ? `${now ? 'Jesteś' : 'Tego dnia było'} <b>${esc(amount(h, Math.abs(diff)))} ${diff > 0 ? 'powyżej' : 'poniżej'} planu</b>, ${diff > 0 ? `czyli ${share}% zapasu` : `czyli brakuje ${share}%`}.` : 'Wynik idzie równo z planem.');
    }
  }
  return `<div class="goalbox" style="--c:${h.color}">
    ${g.single ? '' : `<div><span>${MONTHS_LONG[g.month]}: wymóg ${a(g.monthNeed)}</span><b>${esc(amount(h, g.monthSum))}</b></div>${bar(g.monthNeed ? g.monthSum / g.monthNeed : 1)}`}
    <div><span>${g.year}: cel ${esc(amount(h, g.target))}</span><b>${esc(amount(h, g.total))}</b></div>${bar(g.total / g.target, over > 0 ? g.target / g.total : 0)}
    ${text.length ? `<p>${text.join(' ')}</p>` : ''}</div>`;
}

// ---------- timer ----------

const elapsed = () => state.timer ? Math.max(0, (Date.now() - state.timer.started) / 1000) : 0;

function timerBar() {
  const h = state.timer && habit(state.timer.h);
  if (!h) return '';
  return `<aside class="timerbar" style="--c:${h.color};--ink:${inkOn(h.color)}" aria-label="Działający timer">
    <button class="name" data-act="timer-open"><span class="emoji">${esc(h.icon)}</span><span>${esc(h.name)}</span><b data-live="clock"></b></button>
    <button class="tick on" data-act="timer-stop" aria-label="Zatrzymaj i zapisz">${icon('stop')}</button></aside>`;
}

/** Cel sesji w minutach: dzienny cel albo dzisiejsza porcja celu rocznego. */
function timerGoal(h, n) {
  const g = L.goalInfo(h, n), p = L.planOn(h, n);
  return g ? up(h, g.dayNeed) : p?.target || 0;
}

function openTimer() {
  const h = state.timer && habit(state.timer.h);
  if (!h) return openTimerPicker();
  sheet(`${sheetHead(`${esc(h.icon)} ${esc(h.name)}`)}
    <div class="timer" style="--c:${h.color};--ink:${inkOn(h.color)}">${ring(0, 240, 14, '<b data-live="clock"></b><small data-live="left"></small>', 'data-live="ring"')}
    <button class="btn accent wide" data-act="timer-stop">${icon('stop')} Zatrzymaj i zapisz</button>
    <button class="btn plain" data-act="timer-cancel">Odrzuć bez zapisu</button></div>
    <p class="hint">Możesz zamknąć aplikację. Czas liczy się dalej i po powrocie będzie poprawny.</p>`, 'small');
  tick();
}

function openTimerPicker() {
  const list = active().filter(h => h.type === 'time' && L.planOn(h, today()));
  if (list.length === 1) return startTimer(list[0].id);
  sheet(`${sheetHead('Włącz timer')}${list.length ? `<div class="picker">${list.map(h => `<button class="btn wide" data-act="timer-start" data-h="${h.id}"><span class="emoji">${esc(h.icon)}</span> ${esc(h.name)}</button>`).join('')}</div>`
    : '<p>Timer działa dla nawyków mierzonych w minutach. Dodaj taki nawyk, np. czytanie.</p><button class="btn primary wide" data-act="new">Nowy nawyk</button>'}`, 'small');
}

function startTimer(id) {
  const now = Date.now(), ops = [];
  selected = today();
  if (state.timer?.h === id) return openTimer();
  if (state.timer) {
    const t = state.timer;
    ops.push(stopOp(t, elapsed()));
    toast(`Zapisano poprzedni timer: ${habit(t.h).name}, ${clock(elapsed())}`);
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
  toast(`${h.name}: zapisano ${sec < 60 ? Math.round(sec) + ' s' : minutes(sec / 60)}`, () => push({ t: 'session.delete', h: t.h, started: t.started }));
}

function askLongTimer() {
  const min = Math.round(elapsed() / 60);
  sheet(`${sheetHead('Ile zapisać?')}<p>Timer działał ${minutes(min)}. Jeśli został włączony przez pomyłkę, popraw czas.</p>
    <form class="form" data-form="long"><label>Minuty<input name="min" type="number" inputmode="numeric" min="0" max="1440" value="${Math.min(1440, min)}" required></label><button class="btn primary wide">Zapisz</button></form>`, 'small');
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
  const live = { clock: clock(sec), value: num(Math.floor(total / 60)), left: goal > total ? `do celu ${clock(Math.ceil(goal - total))}` : goal ? 'cel osiągnięty' : '' };
  document.querySelectorAll('[data-live]').forEach(el => {
    if (el.dataset.live === 'ring') {
      const c = el.querySelector('.val'), len = +c.getAttribute('stroke-dasharray');
      c.setAttribute('stroke-dashoffset', len * (1 - Math.min(1, goal ? total / goal : 1)));
      c.setAttribute('opacity', 1);
    } else if (el.textContent !== live[el.dataset.live]) el.textContent = live[el.dataset.live];
  });
  if (tickPrev?.started === t.started && goal && tickPrev.total < goal && total >= goal) {
    beep();
    toast(`${h.name}: cel osiągnięty`);
    if (document.hidden && state.prefs.notify && window.Notification?.permission === 'granted') {
      navigator.serviceWorker?.ready.then(r => r.showNotification(`${h.icon} ${h.name}`, { body: 'Cel osiągnięty. Timer dalej liczy.', icon: 'icons/icon-192.png', tag: 'timer' }));
    }
  }
  tickPrev = { started: t.started, total };
  if (state.prefs.wake && !wakeLock && !document.hidden && $('#sheet').open && $('.timer')) {
    navigator.wakeLock?.request('screen').then(l => { wakeLock = l; l.addEventListener('release', () => { wakeLock = null; }); }).catch(() => {});
  }
  alarm = setTimeout(tick, 1000 - (sec * 1000) % 1000 + 5);
}

// ---------- lista nawyków ----------

export function planText(h, n = today()) {
  if (h.type === 'bad') return 'zły nawyk, wpisy z godziną';
  if (h.type === 'run') return 'licznik przerwy';
  const p = L.planOn(h, n) || h.plans.findLast(x => x.active) || h.plans[0];
  const goal = h.type === 'check' ? '' : amount(h, p.target);
  const when = {
    daily: 'codziennie', weekly: `${p.per_week} ${plural(p.per_week, 'raz', 'razy', 'razy')} w tygodniu`,
    monthly: `${p.per_week} ${plural(p.per_week, 'raz', 'razy', 'razy')} w miesiącu`,
    days: DAYS.filter((_, i) => p.days >> i & 1).join(', '), yearly: `w ${L.yearOf(p.fromN)} roku`,
  }[p.freq];
  return [goal, when].filter(Boolean).join(p.freq === 'yearly' ? ' ' : ' · ');
}

function habitsView() {
  const list = active(), arch = state.habits.filter(h => h.archived), t = today();
  if (!state.habits.length) return templatesView();
  const row = (h, i) => `<li data-key="h${h.id}" style="--c:${h.color}"><span class="emoji">${esc(h.icon)}</span>
    <div class="grow"><b>${esc(h.name)}</b><small>${esc(planText(h))}${h.start > t ? ` · start ${date(h.start)}` : !h.archived && !L.planOn(h, t) ? ' · zakończony' : ''}</small></div>
    ${h.archived ? `<button class="btn" data-act="restore" data-h="${h.id}">Przywróć</button><button class="btn danger" data-act="delete" data-h="${h.id}">Usuń</button>` : `
    <label class="switch onmain"><small>Na głównym</small><input type="checkbox" role="switch" data-act-change="hide" data-h="${h.id}" aria-label="${esc(h.name)}: pokazuj na głównym" ${h.hidden ? '' : 'checked'}></label>
    <button class="round" data-act="move" data-h="${h.id}" data-d="-1" aria-label="${esc(h.name)}: wyżej" ${i ? '' : 'disabled'}>${icon('up')}</button>
    <button class="round" data-act="move" data-h="${h.id}" data-d="1" aria-label="${esc(h.name)}: niżej" ${i < list.length - 1 ? '' : 'disabled'}>${icon('down')}</button>
    <button class="round" data-act="edit" data-h="${h.id}" aria-label="${esc(h.name)}: edytuj">${icon('edit')}</button>`}</li>`;
  return `<h1>Nawyki</h1><ul class="list card active">${list.map(row).join('') || '<li class="muted">Brak aktywnych nawyków.</li>'}</ul>
    ${arch.length ? `<h2>Archiwum</h2><ul class="list card">${arch.map(row).join('')}</ul>` : ''}`;
}

// ---------- ustawienia ----------

function settingsView() {
  const p = state.prefs, standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad/i.test(navigator.userAgent);
  const sw = (k, name, hint) => `<label class="switch"><span>${name}<small>${hint}</small></span><input type="checkbox" role="switch" data-act-change="pref" data-k="${k}" ${p[k] ? 'checked' : ''}></label>`;
  return `<h1>Ustawienia</h1><div class="cols">
  ${standalone ? '' : `<section class="card"><h2>Na telefonie i komputerze</h2>${installPrompt ? '<p>Dodaj aplikację jako ikonę. Otworzy się bez paska przeglądarki i zadziała też offline.</p><button class="btn primary" data-act="install">Zainstaluj</button>'
    : ios ? '<p>W Safari dotknij przycisku Udostępnij, a potem „Do ekranu początkowego”.</p>' : '<p>W menu przeglądarki wybierz „Zainstaluj aplikację” albo „Dodaj do ekranu głównego”.</p>'}</section>`}
  <section class="card"><h2>Widget na iPhonie</h2><p>Kafelek na ekranie początkowym z przyciskiem „+”. Dodaje wpis bez otwierania aplikacji.</p>
    <button class="btn" data-act="widget">Ustaw widget</button></section>
  <section class="card"><h2>Dzień i timer</h2>
    <label class="switch"><span>Nowy dzień zaczyna się o<small>Dla osób, które kończą dzień po północy</small></span><select data-act-change="pref" data-k="day_start">${[0, 1, 2, 3, 4, 5, 6].map(i => `<option value="${i}" ${i === p.day_start ? 'selected' : ''}>${i}:00</option>`).join('')}</select></label>
    ${sw('sound', 'Dźwięk po osiągnięciu celu', 'Gdy timer jest otwarty')}${sw('wake', 'Nie wygaszaj ekranu', 'Gdy widać duży timer')}${sw('notify', 'Powiadomienie o celu', 'Telefon może je opóźnić lub zatrzymać, gdy uśpi aplikację')}</section>
  <section class="card"><h2>Dane</h2><p>Kopia JSON zawiera wszystko i można ją wczytać z powrotem. CSV otworzysz w Excelu.</p>
    <div class="actions"><a class="btn" href="api.php?a=export" download>Pobierz kopię</a><a class="btn" href="api.php?a=csv" download>Pobierz CSV</a>${state.habits.some(h => L.isTracked(h) || h.events.length) ? `<a class="btn" href="api.php?a=csv_events&amp;tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}" download>CSV wpisów z godziną</a>` : ''}<label class="btn">Wczytaj kopię<input type="file" accept=".json,application/json" data-act-change="import" class="sr"></label></div></section>
  ${visitsCard()}
  <section class="card"><h2>Bezpieczeństwo</h2><form class="form" data-form="password"><input type="text" value="habits" autocomplete="username" hidden>
    <label>Obecne hasło<input name="old" type="password" required autocomplete="current-password"></label><label>Nowe hasło (min. 10 znaków)<input name="new" type="password" minlength="10" required autocomplete="new-password"></label>
    <button class="btn">Zmień hasło</button><p class="hint">Zmiana hasła i wylogowanie innych urządzeń wyłącza też widget.</p></form>
    <div class="actions"><button class="btn" data-act="logout-others">Wyloguj inne urządzenia</button><button class="btn danger" data-act="logout">Wyloguj</button></div></section></div>`;
}

/** Widget działa w darmowej aplikacji Scriptable: iOS nie daje stronom własnych widgetów. */
function widgetSheet(active, script = '') {
  sheet(`${sheetHead('Widget na iPhonie')}<p class="muted">Zrób to na telefonie. Potrzebny jest iOS 17 lub nowszy.</p>
    <ol class="steps"><li>Zainstaluj darmową aplikację <a href="https://apps.apple.com/app/id1405459188" target="_blank" rel="noopener">Scriptable</a>.</li>
      <li>${script ? `<button class="btn primary" data-act="widget-copy">Kopiuj skrypt</button><textarea id="widget-script" readonly rows="4" aria-label="Skrypt widgetu">${esc(script)}</textarea>`
    : `<button class="btn primary" data-act="widget-new">Utwórz skrypt</button>${active ? '<small>Widget jest już ustawiony. Nowy skrypt wyłączy poprzedni.</small>' : ''}`}</li>
      <li>W Scriptable kliknij „+”, wklej skrypt i nazwij go „Habits”.</li>
      <li>Na ekranie początkowym dodaj widget Scriptable. Przytrzymaj go, wybierz edycję i w polu „Script” wskaż „Habits”.</li>
      <li>W polu „Parameter” wpisz nazwę nawyku, np. „${esc(sampleName())}”. Po przecinku możesz podać kilka: mały widget mieści 1, średni 4, duży 8. Puste pole pokaże pierwsze nawyki z ekranu głównego.</li></ol>
    <p class="hint">Skrypt zawiera klucz, który pozwala tylko widzieć dzisiejszy stan i dodawać wpisy. Nie wysyłaj go nikomu.</p>
    ${active || script ? '<button class="btn plain danger" data-act="widget-off">Wyłącz widget</button>' : ''}`);
}
const sampleName = () => (active().find(h => !h.hidden && h.type !== 'run') || { name: 'Woda' }).name;

// ---------- akcje ----------

export function ask(title, text, label, fn) {
  sheet(`${sheetHead(esc(title))}<p>${esc(text)}</p><div class="actions"><button class="btn" data-act="close">Anuluj</button><button class="btn danger" id="ask-ok">${esc(label)}</button></div>`, 'small');
  $('#ask-ok').onclick = async e => { e.target.disabled = true; if (await attempt(fn)) closeSheet(); else e.target.disabled = false; };
}
export async function attempt(fn) {
  try { await fn(); return true; } catch (e) { toast(e.status || e.name === 'Error' ? e.message : 'Brak połączenia. Spróbuj ponownie.'); return false; }
}
const day = () => L.ds(selected);
/** Godzina wpisu; dwa wpisy nawyku nie mogą mieć tej samej milisekundy. */
const stampFor = h => { let at = Date.now(); while (h.events.some(e => e.at === at)) at++; return at; };
const again = (el, id) => { if (el.dataset.reopen) { const act = el.dataset.act, sign = el.dataset.sign; openHabit(id); $(`#sheet [data-act="${act}"]${sign ? '[data-sign]' : ':not([data-sign])'}`)?.focus(); } };

const actions = {
  ...statsActions, ...editorActions, ...trackActions,
  reveal: () => { revealed = !revealed; render(); },
  retry: () => { state.online = true; state.error = null; render(); sync(); },
  new: () => openEditor(),
  edit: el => openEditor(habit(el.dataset.h)),
  close: () => closeSheet(),
  day: el => { selected = +el.dataset.day; if (route()[0] !== 'dzis') location.hash = 'dzis'; render(); },
  calendar: el => toggleCalendar(el),
  'pick-day': () => {
    const d = sheet(`${sheetHead('Wybierz dzień')}<div class="calendar"></div>`, 'small');
    calendar($('.calendar', d), { view: selected, selected, min: L.dn('2000-01-01'), max: today(), pick: n => { selected = n; closeSheet(); render(); } });
  },
  week: el => { selected = Math.min(today(), selected + +el.dataset.d); render(); },
  'event-form': el => { setTrackDay(route()[0] === 'dzis' ? selected : today()); trackActions['event-form'](el); },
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
    const at = delta > 0 ? stampFor(h) : undefined; // minus skraca najnowsze wpisy
    push({ t: 'entry.add', h: h.id, day: d, delta, at });
    if (!el.dataset.reopen) toast(`${h.name}: +${amount(h, h.step)}${!wasDone && L.isDone(habit(h.id), selected) ? ', cel osiągnięty' : ''}`, () => push({ t: 'event.delete', h: h.id, at }));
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
  'timer-cancel': () => { const t = state.timer; closeSheet(); if (t) { push(stopOp(t, 0)); toast('Timer odrzucony'); } },
  move: async el => {
    const ids = active().map(h => h.id), i = ids.indexOf(+el.dataset.h), j = i + +el.dataset.d;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await attempt(() => pushOnline({ t: 'habit.order', ids: [...ids, ...state.habits.filter(h => h.archived).map(h => h.id)] }));
  },
  restore: el => attempt(() => pushOnline({ t: 'habit.restore', h: +el.dataset.h, day: L.ds(today()) })),
  delete: el => {
    const h = habit(el.dataset.h);
    ask(`Usunąć: ${h.name}?`, 'Znikną też wszystkie wpisy i statystyki tego nawyku. Tego nie da się cofnąć.', 'Usuń na zawsze', () => pushOnline({ t: 'habit.delete', h: h.id }));
  },
  install: async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; render(); },
  widget: () => attempt(async () => widgetSheet((await api('widget_state')).active)),
  'widget-new': el => attempt(async () => {
    el.disabled = true;
    try {
      const source = await (await fetch('js/widget.js')).text(), { key } = await api('widget_new');
      widgetSheet(true, source.replace('__URL__', new URL('./', location).href.split('#')[0]).replace('__KEY__', key));
    } finally { el.disabled = false; }
  }),
  'widget-copy': async () => {
    const t = $('#widget-script');
    try { await navigator.clipboard.writeText(t.value); toast('Skrypt skopiowany'); } catch { t.select(); toast('Zaznaczono skrypt. Skopiuj go ręcznie.'); }
  },
  'widget-off': () => attempt(async () => { await api('widget_off'); closeSheet(); toast('Widget wyłączony'); }),
  'logout-others': () => attempt(async () => { await api('logout_others'); toast('Pozostałe urządzenia wylogowane'); }),
  logout: async () => {
    const out = async () => { await api('logout'); wipe(); state.need = 'login'; state.loaded = false; render(); };
    if (pending() && !await sync()) ask('Wylogować?', 'Część zmian nie została jeszcze wysłana i przepadnie.', 'Wyloguj mimo to', out);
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
    const k = el.dataset.k, v = k === 'day_start' ? +el.value : el.checked;
    if (k === 'notify' && v && await window.Notification?.requestPermission() !== 'granted') {
      el.checked = false;
      return toast('Przeglądarka nie pozwoliła na powiadomienia');
    }
    push({ t: 'prefs', prefs: { ...state.prefs, [k]: v } });
  },
  import: async el => {
    const file = el.files[0];
    el.value = '';
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { return toast('To nie jest plik kopii zapasowej'); }
    ask('Wczytać kopię?', `Kopia z ${data.exported ? moment(new Date(data.exported).getTime()) : 'nieznanego dnia'} zastąpi wszystkie obecne nawyki i wpisy.`, 'Zastąp dane', async () => { await api('import', data); await fresh(); toast('Kopia wczytana'); });
  },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled) actions[el.dataset.act]?.(el, e);
  if (e.target.id === 'sheet') closeSheet(); // kliknięcie w tło
});
document.addEventListener('change', e => { const a = e.target.dataset.actChange; if (a) (changes[a] || actions[a])?.(e.target); });
document.addEventListener('submit', async e => {
  const f = e.target, v = Object.fromEntries(new FormData(f));
  if (f.id === 'login') {
    e.preventDefault();
    const err = $('.error', f), b = $('button', f);
    b.disabled = true;
    try { await api('login', { password: v.password }); state.need = null; await sync(); }
    catch (x) { err.textContent = x.status ? x.message : 'Brak połączenia z serwerem.'; err.hidden = false; }
    b.disabled = false;
  }
  if (['event', 'run', 'stop'].includes(f.dataset.form)) { e.preventDefault(); trackSubmit(f, v, e.submitter); }
  if (f.dataset.form === 'long') { e.preventDefault(); stopTimer(v.min * 60); }
  if (f.dataset.form === 'password') { e.preventDefault(); if (await attempt(() => api('password', v))) { f.reset(); toast('Hasło zmienione'); } }
});
$('#sheet').addEventListener('close', () => { $('#sheet').innerHTML = ''; placeToast(); wakeLock?.release().catch(() => {}); });

const openFromHash = () => { if (location.hash === '#timer' && state.loaded && !state.need) { history.replaceState(null, '', '#dzis'); render(); openTimer(); return true; } };
window.addEventListener('hashchange', () => { if (openFromHash()) return; render(); scrollTo(0, 0); });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (route()[0] === 'ustawienia') render(); });
window.addEventListener('online', () => sync());
window.addEventListener('resize', () => { if (route()[0] === 'statystyki') render(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { revealed = false; if (state.loaded && !state.need) render(); } else { newDay(); look(true); sync(); checkUpdate(); } });
// okno zasłonięte innym programem nie zawsze zgłasza ukrycie
for (const type of ['focus', 'pointerdown']) window.addEventListener(type, () => look(true));
setInterval(tickDurations, 1000);
// miejsce w rankingu i paski zmieniają się same z upływem czasu
setInterval(() => { if (!document.hidden && state.loaded && !state.need && ['dzis', 'statystyki'].includes(route()[0]) && active().some(L.isTracked)) render(); }, 60000);
let syncing = false; // zmiany z innych urządzeń co 15 s, gdy aplikacja jest na ekranie
setInterval(() => { newDay(); look(); if (!document.hidden && !state.need && !syncing) { syncing = true; sync().finally(() => { syncing = false; }); } }, 15000);

function newDay() {
  const t = today();
  if (t === lastToday) return;
  if (selected === lastToday || selected > t) selected = t;
  lastToday = t;
  render();
}

listen(() => { newDay(); render(); look(); }, (id, msg) => toast(msg));
initTooltip();
if (!openFromHash()) render();
look();
sync().then(() => openFromHash());

// Nowa wersja włącza się sama; przy otwartym oknie czeka na jego zamknięcie, żeby nie przerwać pisania.
let checkUpdate = () => {};
if ('serviceWorker' in navigator) {
  const had = navigator.serviceWorker.controller, dialog = $('#sheet');
  navigator.serviceWorker.register('sw.php', { scope: './' }).then(r => { checkUpdate = () => r.update().catch(() => {}); }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    if (dialog.open) dialog.addEventListener('close', () => location.reload(), { once: true });
    else location.reload();
  });
}
