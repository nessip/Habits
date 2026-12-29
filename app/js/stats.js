// Statystyki: ranking, heatmapa i ekran analizy.
import { state, push, habit } from './store.js';
import * as L from './logic.js';
import { esc, num, pct, plural, minutes, amount, date, longDate, DAYS, DAYS_LONG, MONTHS, bar, chart, toast } from './ui.js';
import { trackOverview, trackStats, logList, groupButtons, setGroup } from './track.js';
import { habitCharts, linkCard, mosaic } from './habitcharts.js';
import { goalCards } from './goalcharts.js';
import { yearCharts } from './yearcharts.js';
import { render, today, planText, openHabit } from './app.js';
import { tr } from './i18n.js';

let range = 30, weeks = 53, goalYear = null;
const RANGES = { 7: tr('7 dni'), 30: tr('30 dni'), 90: tr('90 dni'), 365: tr('Rok'), 0: tr('Wszystko') };
const UNIT = { d: [tr('dzień'), tr('dni'), tr('dni')], w: [tr('tydzień'), tr('tygodnie'), tr('tygodni')], m: [tr('miesiąc'), tr('miesiące'), tr('miesięcy')] };
const span = s => `${s.cur} ${plural(s.cur, ...UNIT[s.kind])}`;

export function ranking(habits, t, a = t - 29, name = tr('30 dni')) {
  const rows = habits.map(h => ({ h, r: L.rate(h, a, t, t) })).filter(x => x.r != null).sort((x, y) => y.r - x.r);
  return `<div class="cardhead"><h2>${tr('Ranking nawyków')}</h2><span class="muted">${name}</span></div>
    ${rows.length ? `<ol class="ranking">${rows.map(({ h, r }) => `<li data-key="r${h.id}" style="--c:${h.color}"><a href="#statystyki/${h.id}"><span class="emoji">${esc(h.icon)}</span><span class="grow">${esc(h.name)}</span>${bar(r)}<b>${pct(r)}</b></a></li>`).join('')}</ol>`
    : tr('<p class="muted">Ranking pojawi się po pierwszych wpisach.</p>')}`;
}

export function heatmap(habits, t, one = null) {
  const first = L.monday(t) - 7 * (weeks - 1);
  let months = '', cells = '', prev = -1;
  for (let w = 0; w < weeks; w++) {
    const m = L.monthOf(first + w * 7 + 6);
    if (m !== prev && (w > 0 || L.monthOf(first + 27) === m)) months += `<span style="grid-column:${w + 2}">${MONTHS[m]}</span>`;
    prev = m;
    for (let i = 0; i < 7; i++) {
      const n = first + w * 7 + i;
      if (n > t) continue;
      const c = one ? cellFor(one, n) : cellAll(habits, n);
      cells += `<i class="${c.level < 0 ? 'none' : 'l' + c.level}" style="grid-area:${i + 2}/${w + 2}" data-act="day" data-day="${n}" data-tip="${esc(date(n) + '\n' + c.tip)}"></i>`;
    }
  }
  const labels = [0, 2, 4, 6].map(i => `<span class="d" style="grid-area:${i + 2}/1">${DAYS[i]}</span>`).join('');
  return `<div class="cardhead"><h2>${one ? tr('Kalendarz') : tr('Wszystkie nawyki')}</h2><select data-act-change="weeks" aria-label="${tr('Zakres kalendarza')}">${[13, 26, 53].map(w => `<option value="${w}" ${w === weeks ? 'selected' : ''}>${w} ${plural(w, 'tydzień', 'tygodnie', 'tygodni')}</option>`).join('')}</select></div>
    <div class="heat-scroll" ${one ? `style="--c:${one.color}"` : ''}><div class="heatgrid" style="--w:${weeks}">${months}${labels}${cells}</div></div>
    <div class="legend"><span><i class="none"></i> ${tr('Bez planu</span><span>Mniej <i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i> Więcej')}</span></div>`;
}
const level = s => s <= 0 ? 0 : s >= 1 ? 4 : s >= .67 ? 3 : s >= .34 ? 2 : 1;
function cellAll(habits, n) {
  const s = L.dayScore(habits, n);
  return s.total ? { level: level(s.score), tip: tr`${pct(s.score)}, ${s.done} z ${s.total}` } : { level: -1, tip: tr('bez planu') };
}
/** Mocniejszy dzień (trzy czwarte dni jest słabszych): pełny kolor dla dni bez celu. */
const usual = h => { const v = [...h.entries.values()].map(e => e.value).filter(Boolean).sort((a, b) => a - b); return v[Math.floor(v.length * .75)] || 1; };
function cellFor(h, n) {
  if (h.type === 'bad') {
    if (n < h.start && n < (h.events[0]?.day ?? n)) return { level: -1, tip: tr('bez wpisów') };
    const v = L.eventSum(h, n, n);
    return { level: v ? Math.max(1, level(v / (h.peak ??= Math.max(...h.events.map(e => L.eventSum(h, e.day, e.day)))))) : 0, tip: amount(h, v) };
  }
  const p = L.planOn(h, n), e = L.entry(h, n);
  if (!p) return e.value ? { level: Math.max(1, level(e.value / (h.usual ??= usual(h)))), tip: h.type === 'check' ? tr('zrobione') : amount(h, e.value) } : { level: -1, tip: tr('bez planu') }; // historia sprzed początku śledzenia
  if (e.skipped) return { level: -1, tip: tr('pominięte') };
  const tip = h.type === 'check' ? (e.value ? tr('zrobione') : tr('nie zrobione')) : amount(h, e.value);
  if (p.freq === 'yearly') return { level: level(e.value / (p.target / 365)), tip };
  if (!e.value && !L.isDue(h, n)) return { level: -1, tip: tr('dzień bez obowiązku') };
  return { level: level(L.progress(h, n)), tip };
}

// ---------- ekran statystyk ----------

export const kpi = (label, value, note = '') => `<div class="card kpi"><span>${label}</span><b>${value}</b><small>${note}</small></div>`;
export const card = (title, sub, body, cls = '') => `<section class="card ${cls}"><div class="cardhead"><h2>${title}</h2></div>${sub ? `<p class="muted">${sub}</p>` : ''}${body}</section>`;
const label = b => b.kind === 'd' ? date(b.start) : b.kind === 'w' ? date(b.start) : MONTHS[L.monthOf(b.start)];
const long = b => b.kind === 'd' ? longDate(b.start) : b.kind === 'w' ? `${date(b.start)} – ${date(b.end)}` : date(b.start).slice(0, 7);
const PER = { d: tr('dziennie'), w: tr('tygodniowo'), m: tr('miesięcznie') };
/** Szerokość wykresu: karta na telefonie zajmuje całość, na komputerze pół ekranu. */
export const width = (wide = false) => { const W = Math.min(document.documentElement.clientWidth, 1400); return W < 900 ? Math.max(260, W - 32 - 40) : wide ? W - 80 - 48 : (W - 80 - 20) / 2 - 48; };
export const table = (head, rows) => `<details><summary>${tr('Pokaż dane w tabeli')}</summary><div class="scroll"><table><thead><tr>${head.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;

function delta(now, before) {
  if (now == null || before == null) return '';
  const d = Math.round((now - before) * 100);
  return d ? tr`${d > 0 ? '▲ +' : '▼ −'}${Math.abs(d)} pkt proc. do poprzedniego okresu` : tr('bez zmian do poprzedniego okresu');
}

export function statsView(id) {
  const t = today(), one = id ? habit(id) : null;
  const all = state.habits.filter(h => h.start <= t);
  if (one && L.isTracked(one)) return `${filters(one)}<div style="--c:${one.color}" class="onehabit"><p class="lead"><span class="emoji">${esc(one.icon)}</span> <b>${esc(one.name)}</b></p>${trackStats(one, t)}</div>`;
  if (!all.length) return tr('<h1>Statystyki</h1><p class="muted">Statystyki pojawią się, gdy ruszy pierwszy nawyk.</p>');
  if (one && one.start > t) return `${filters(one)}<p class="muted">${tr`Ten nawyk rusza ${date(one.start)}. ${esc(planText(one))}.`}</p>`;
  const firstDay = one ? L.firstDay(one) : Math.min(...all.map(h => h.start));
  const a = range ? Math.max(t - range + 1, firstDay) : firstDay;
  const prev = range && firstDay <= t - range ? [t - 2 * range + 1, t - range] : null;
  return filters(one) + (one ? habitStats(one, a, t, prev) : overall(all, a, t, prev));
}

function filters(one) {
  const tracked = one && L.isTracked(one);
  return `<div class="statshead"><h1>${tr('Statystyki')}</h1><div class="filters"><select data-act-change="stat-habit" aria-label="${tr('Nawyk')}"><option value="">${tr('Wszystkie nawyki')}</option>${state.habits.map(h => `<option value="${h.id}" ${h === one ? 'selected' : ''}>${esc(h.icon)} ${esc(h.name)}${h.archived ? tr(' (archiwum)') : ''}</option>`).join('')}</select>
    ${tracked ? (one.type === 'bad' ? groupButtons() : '') : `<div class="seg" role="group" aria-label="${tr('Zakres')}">${Object.entries(RANGES).sort((x, y) => (+x[0] || 1e9) - (+y[0] || 1e9)).map(([k, n]) => `<button data-act="range" data-r="${k}" aria-pressed="${+k === range}">${n}</button>`).join('')}</div>`}</div></div>`;
}

function trend(habits, a, t) {
  const daily = t - a < 31;
  return L.buckets(a, t).map(b => {
    const value = daily ? L.dayScore(habits, b.start).score ?? (L.rate(habits, b.start, b.end, t)) : L.rate(habits, b.start, b.end, t);
    return { label: label(b), long: long(b), value, tip: `${long(b)}\n${value == null ? tr('bez planu') : pct(value)}` };
  });
}
const pctChart = (items, type, title, wide) => chart(items, { type, max: 1, fmt: v => Math.round(v * 100) + '%', width: width(wide), title });

function weekdays(habits, a, t) {
  const acc = DAYS.map(() => [0, 0]);
  for (let n = a; n <= t; n++) {
    const s = L.dayScore(habits, n);
    if (s.total && !(n === t && s.done < s.total)) { acc[L.weekday(n)][0] += s.score; acc[L.weekday(n)][1]++; }
  }
  return acc.map(([s, c], i) => ({ label: DAYS[i], value: c ? s / c : null, tip: `${DAYS_LONG[i]}\n${c ? pct(s / c) : tr('brak danych')}` }));
}

function hours(sessions) {
  const h = Array(24).fill(0);
  for (const s of sessions) h[new Date(s.started).getHours()] += s.seconds / 60;
  return h.map((v, i) => ({ label: String(i), value: v, tip: `${i}:00–${i + 1}:00\n${minutes(v)}` }));
}

function overall(list, a, t, prev) {
  const all = list.filter(h => !L.isTracked(h)), tracked = trackOverview(list.filter(L.isTracked), t);
  if (!all.length) return `<div class="cols">${tracked}</div>`;
  const r = L.rate(all, a, t, t), before = prev && L.rate(all, ...prev, t), perfect = L.perfectDays(all, a, t, t);
  const ever = L.perfectDays(all, Math.min(...all.map(h => h.start)), t, t);
  const sessions = state.sessions.filter(s => s.day >= a && s.day <= t);
  let done = 0, min = 0;
  for (const h of all) for (const [n, e] of h.entries) if (n >= a && n <= t && !e.skipped) {
    if (L.isDone(h, n) || (L.isGoal(h) && e.value > 0)) done++;
    if (h.type === 'time') min += e.value;
  }
  const items = trend(all, a, t), wd = weekdays(all, a, t);
  const rows = all.map(h => ({ h, r: L.rate(h, a, t, t), p: prev && L.rate(h, ...prev, t), s: L.streaks(h, t), sum: L.sum(h, a, t) })).sort((x, y) => (y.r ?? -1) - (x.r ?? -1));
  const best = wd.filter(x => x.value != null).sort((x, y) => y.value - x.value);
  return `<div class="kpis">${kpi(tr('Skuteczność'), pct(r), delta(r, before))}
    ${kpi(tr('Idealne dni'), num(perfect.count), tr`z ${t - a + 1} ${plural(t - a + 1, 'dnia', 'dni', 'dni')}`)}
    ${kpi(tr('Seria idealnych dni'), num(ever.cur), tr`rekord: ${ever.best}`)}
    ${kpi(tr('Zaliczenia'), num(done), tr('wpisy z osiągniętym celem'))}
    ${kpi(tr('Czas'), minutes(min), sessions.length ? tr`${sessions.length} ${plural(sessions.length, 'sesja', 'sesje', 'sesji')} z timerem` : tr('nawyki w minutach'))}</div>
  <div class="cols">${tracked}
    ${card(tr('Realizacja w czasie'), t - a < 31 ? tr('Średni postęp każdego dnia') : tr('Skuteczność ') + (t - a < 120 ? tr('tygodniowa') : tr('miesięczna')), pctChart(items, 'line', tr('Realizacja w czasie')) + table([tr('Okres'), tr('Wynik')], items.map(i => [i.long, pct(i.value)])))}
    ${card(tr('Dni tygodnia'), best.length > 1 ? tr`Najlepiej: ${DAYS_LONG[DAYS.indexOf(best[0].label)]}, najsłabiej: ${DAYS_LONG[DAYS.indexOf(best.at(-1).label)]}` : '', pctChart(wd, 'bar', tr('Skuteczność według dni tygodnia')))}
    <section class="card wide heat">${heatmap(all, t)}</section>
    ${mosaic(list, t)}${linkCard(list, t)}
    <section class="card">${ranking(all.filter(h => !h.archived), t, a, RANGES[range])}</section>
    ${card(tr('Pory dnia'), sessions.length ? tr('Minuty z timerem według godziny startu') : '', sessions.length ? chart(hours(sessions), { width: width(), title: tr('Minuty według godziny') }) : tr('<p class="muted">Tu zobaczysz, o której najczęściej używasz timera.</p>'))}
    ${card(tr('Wszystkie liczby'), '', `<div class="scroll"><table><thead><tr><th>${tr('Nawyk')}</th><th>${tr('Skuteczność')}</th><th>${tr('Zmiana')}</th><th>${tr('Seria')}</th><th>${tr('Rekord')}</th><th>${tr('Suma')}</th></tr></thead><tbody>${rows.map(({ h, r: x, p, s, sum }) => `<tr><td><a href="#statystyki/${h.id}">${esc(h.icon)} ${esc(h.name)}</a></td><td>${pct(x)}</td><td>${x == null || p == null ? '–' : (x - p >= .005 ? '▲ +' : x - p <= -.005 ? '▼ −' : '') + Math.abs(Math.round((x - p) * 100))}</td><td>${span(s)}</td><td>${s.best}</td><td>${h.type === 'check' ? num(sum) + '×' : esc(amount(h, sum))}</td></tr>`).join('')}</tbody></table></div>`, 'wide')}
  </div>`;
}

function habitStats(h, a, t, prev) {
  const r = L.rate(h, a, t, t), before = prev && L.rate(h, ...prev, t), s = L.streaks(h, t), isGoal = L.isGoal(h), check = h.type === 'check';
  const vals = [...h.entries].filter(([n, e]) => n >= a && n <= t && e.value > 0);
  const total = vals.reduce((x, [, e]) => x + e.value, 0), max = vals.reduce((m, x) => !m || x[1].value > m[1].value ? x : m, null);
  const doneDays = vals.filter(([n]) => L.isDone(h, n)).length;
  const sessions = state.sessions.filter(x => x.h === h.id && x.day >= a && x.day <= t);
  const p = L.planOn(h, t), bs = L.buckets(a, t), kind = bs[0].kind;
  const items = bs.map(b => {
    let value = 0;
    for (let n = b.start; n <= b.end; n++) value += check ? (L.isDone(h, n) ? 1 : 0) : L.entry(h, n).value;
    return { label: label(b), long: long(b), value, tip: `${long(b)}\n${check ? num(value) + '×' : amount(h, value)}` };
  });
  const ref = !check && p && !isGoal && kind === 'd' ? { value: p.target, name: tr`cel ${amount(h, p.target)}` } : undefined;
  const wd = DAYS.map((d, i) => {
    let sum = 0, c = 0;
    for (let n = a; n <= t; n++) if (L.weekday(n) === i && (n < h.start || L.planOn(h, n)) && !L.entry(h, n).skipped && (n < t || L.entry(h, n).value)) { c++; sum += check ? +L.isDone(h, n) : L.entry(h, n).value; }
    const v = c ? sum / c : null;
    return { label: d, value: v, tip: `${DAYS_LONG[i]}\n${v == null ? tr('brak danych') : check ? pct(v) : tr('średnio ') + amount(h, Math.round(v * 10) / 10)}` };
  });
  const secs = sessions.reduce((x, y) => x + y.seconds, 0), longest = Math.max(0, ...sessions.map(x => x.seconds));
  const goal = isGoal ? goalCards(h, t, goalYear) : { top: '', more: '' };
  const more = habitCharts(h, t, a, sessions.length ? [w => card(tr('Pory dnia'), tr('Minuty z timerem według godziny startu'), chart(hours(sessions), { width: width(w), title: tr('Pory dnia') }), w ? 'wide' : '')] : []);
  return `<div style="--c:${h.color}" class="onehabit"><p class="lead"><span class="emoji">${esc(h.icon)}</span> <b>${esc(h.name)}</b> <span class="muted">${esc(planText(h))}</span></p>
  <div class="kpis">${kpi(tr('Skuteczność'), pct(r), delta(r, before) || (isGoal ? tr('względem planu') : ''))}${kpi(tr('Obecna seria'), span(s), tr`rekord: ${s.best} ${plural(s.best, ...UNIT[s.kind])}`)}
    ${check || isGoal ? '' : kpi(tr('Dni z celem'), num(doneDays), tr`${vals.length} ${plural(vals.length, 'dzień', 'dni', 'dni')} z wpisem`)}
    ${check ? kpi(tr('Zaliczenia'), num(doneDays), RANGES[range].toLowerCase()) : kpi(tr('Suma'), esc(amount(h, total)), RANGES[range].toLowerCase())}
    ${check ? '' : kpi(tr('Średnio w aktywny dzień'), vals.length ? esc(amount(h, Math.round(total / vals.length * 10) / 10)) : '–', max ? tr`najwięcej: ${esc(amount(h, max[1].value))}, ${date(max[0])}` : '')}
    ${sessions.length ? kpi(tr('Średnia sesja'), minutes(secs / sessions.length / 60), tr`najdłuższa: ${minutes(longest / 60)}`) : ''}</div>
  <div class="cols">${goal.top}
    ${card(check ? tr('Zaliczenia w czasie') : tr('Wartości w czasie'), PER[kind], chart(items, { ref, fmt: h.type === 'time' && Math.max(...items.map(i => i.value)) >= 300 ? v => num(v / 60, 1) + ' h' : undefined, width: width(), title: tr('Wartości w czasie') }) + table([tr('Okres'), tr('Wartość')], items.map(i => [i.long, check ? num(i.value) + '×' : esc(amount(h, i.value))])))}
    ${card(tr('Dni tygodnia'), check ? tr('Jak często zaliczone') : tr('Średnia dzienna'), check ? pctChart(wd, 'bar', tr('Dni tygodnia')) : chart(wd, { width: width(), title: tr('Dni tygodnia') }))}
    ${more.top}
    <section class="card wide heat">${heatmap(null, t, h)}</section>
    ${goal.more}${more.more}${yearCharts(h, t, isGoal)}
    ${check ? '' : `<section class="card wide"><div class="cardhead"><h2>${tr('Wpisy')}</h2>${h.archived || !p ? '' : `<button class="btn" data-act="event-form" data-h="${h.id}">${tr('Dodaj wpis')}</button>`}</div>${logList(h, L.dayLog(h, state.sessions, a, t).slice(0, 100))}</section>`}
  </div></div>`;
}

export const statsActions = {
  group: el => { setGroup(el.dataset.g); render(); },
  range: el => { range = +el.dataset.r; render(); },
  'goal-year': el => { goalYear = +el.value; render(); },
  weeks: el => { weeks = +el.value; render(); },
  'stat-habit': el => { location.hash = 'statystyki' + (el.value ? '/' + el.value : ''); },
  'session-del': el => {
    push({ t: 'session.delete', h: +el.dataset.h, started: +el.dataset.s });
    if (el.dataset.reopen) openHabit(+el.dataset.h);
    toast(tr('Sesja usunięta, jej czas odjęty'));
  },
};
