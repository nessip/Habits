// Adding and editing a habit, and the welcome screen with ready-made suggestions.
import { pushOnline, uuid, state } from './store.js';
import * as L from './logic.js';
import { $, esc, num, minutes, amount, plural, DAYS, toast, sheet, closeSheet } from './ui.js';
import { dateField, toIso, checkDate } from './dates.js';
import { today, active, attempt, ask, sheetHead, up } from './app.js';
import { tr } from './i18n.js';

const COLORS = { '#0a84ff': tr('blue'), '#30b0c7': tr('teal'), '#34c759': tr('green'), '#ffd60a': tr('yellow'), '#ff9f0a': tr('orange'), '#ff375f': tr('pink'), '#af52de': tr('purple'), '#5e5ce6': tr('indigo') };
const ICONS = '💧 📖 🧘 💪 🏃 🚶 🐕 🚴 🏊 🤸 🥗 🍎 ☕ 💊 😴 ⏰ 🧹 🧠 ✍️ 🎸 🗣️ 💻 💰 🌱 🚬 🍺 🍷 🍬 🚭 📵 ⏳ 🙏 ❤️ 🎯 ⭐'.split(' ');
const UNITS = [tr('pcs'), 'ml', tr('glasses'), 'km', tr('steps'), tr('pages'), tr('reps'), tr('$')];

const T = (icon, name, color, type, target, unit, step, freq = 'daily', per_week = 7) => ({ icon, name, color, type, unit, step, plan: { target, freq, days: 127, per_week } });
const TEMPLATES = [
  T('💧', tr('Water'), '#0a84ff', 'count', 2000, 'ml', 250), T('📖', tr('Reading'), '#af52de', 'time', 30, 'min', 10),
  T('🧘', tr('Meditation'), '#30b0c7', 'time', 10, 'min', 5), T('💪', tr('Gym'), '#ff375f', 'check', 1, '', 1, 'weekly', 3),
  T('🥗', tr('Vegetables with dinner'), '#34c759', 'check', 1, '', 1), T('🏃', tr('Running'), '#ff9f0a', 'count', 5, 'km', 1, 'weekly', 3),
  T('🚶', tr('Walk'), '#ffd60a', 'time', 30, 'min', 10), T('😴', tr('Asleep by 11 pm'), '#5e5ce6', 'check', 1, '', 1),
];
const chosen = new Set();

export function templatesView() {
  return `<div class="welcome"><h1>${tr('Where do you want to start?')}</h1><p class="muted">${tr('Pick ready-made habits or create your own. You can change goals and colors later.')}</p>
    <div class="chips">${TEMPLATES.map((t, i) => `<button class="chip" data-act="template" data-i="${i}" aria-pressed="${chosen.has(i)}" style="--hc:${t.color}"><span class="emoji">${t.icon}</span>${t.name}</button>`).join('')}</div>
    <div class="actions"><button class="btn primary" data-act="templates-add" ${chosen.size ? '' : 'disabled'}>${tr`Add selected${chosen.size ? ` (${chosen.size})` : ''}`}</button><button class="btn" data-act="new">${tr('Custom habit')}</button></div></div>`;
}

const seg = (name, options, value, disabled) => `<div class="seg" role="radiogroup">${Object.entries(options).map(([k, t]) => `<label><input type="radio" name="${name}" value="${k}" ${k === String(value) ? 'checked' : ''} ${disabled?.(k) ? 'disabled' : ''}><span>${t}</span></label>`).join('')}</div>`;

export function openEditor(h) {
  const t = today(), year = L.yearOf(t);
  if (h?.archived) return;
  const p = h ? L.planOn(h, t) || h.plans.findLast(x => x.active) || h.plans[0] : { target: '', freq: 'daily', days: 31, per_week: 3 };
  const v = h || { name: '', icon: '🎯', color: Object.keys(COLORS)[active().length % 8], type: 'check', unit: '', step: '', start_date: L.ds(t) };
  const yearly = p.freq === 'yearly', planYear = h && yearly ? L.yearOf(p.fromN) : L.monthOf(t) >= 10 ? year + 1 : year;
  const years = [...new Set([planYear, year, year + 1])].sort();
  const target = yearly && v.type === 'time' ? Math.round(p.target / 60 * 100) / 100 : p.target;
  const d = sheet(`${sheetHead(h ? tr('Edit habit') : tr('New habit'))}
  <form class="form" id="editor">
    <label>${tr('Name')}<input name="name" maxlength="80" required value="${esc(v.name)}" ${h ? '' : 'autofocus'}></label>
    <fieldset><legend>${tr('Icon')}</legend><div class="icons">${ICONS.map(i => `<button type="button" data-act="icon" data-i="${i}" aria-label="${tr`Icon ${i}`}">${i}</button>`).join('')}</div>
      <label class="inline">${tr('Another emoji')}<input name="icon" maxlength="16" required value="${esc(v.icon)}"></label></fieldset>
    <fieldset><legend>${tr('Color')}</legend><div class="colors">${Object.entries(COLORS).map(([c, n]) => `<label style="--hc:${c}"><input type="radio" name="color" value="${c}" aria-label="${n}" ${c === v.color ? 'checked' : ''}></label>`).join('')}</div></fieldset>
    ${h && L.isLogged(h) ? `<fieldset><legend>${tr('What are you tracking?')}</legend>${seg('type', { tally: tr('Just counting'), bad: tr('Bad habit') }, v.type)}<p class="hint" id="type-hint"></p><p class="hint">${tr('You can change it at any time, all entries stay.')}</p></fieldset>` : ''}
    ${h ? '' : `<fieldset><legend>${tr('What are you tracking?')}</legend>${seg('type', { check: tr('Done / not done'), count: tr('Amount'), time: tr('Time (timer)'), tally: tr('Just counting'), bad: tr('Bad habit'), run: tr('Long timer') }, v.type).replace('seg', 'seg wrap')}<p class="hint" id="type-hint"></p></fieldset>`}
    <fieldset data-if="run"><legend>${tr('Number of runs')}</legend>${seg('better', { less: tr('Fewer is better'), more: tr('More is better') }, v.more ? 'more' : 'less').replace('seg', 'seg wrap')}<p class="hint" id="better-hint"></p></fieldset>
    <fieldset data-if="plan"><legend>${tr('How often?')}</legend>${h && yearly ? tr('<p class="muted">Yearly goal</p><input type="hidden" name="freq" value="yearly">')
      : seg('freq', { daily: tr('Every day'), days: tr('Selected days'), weekly: tr('X times a week'), monthly: tr('X times a month'), ...(h ? {} : { yearly: tr('Yearly goal') }) }, p.freq).replace('seg', 'seg wrap')}
      <div class="days" data-if="days">${DAYS.map((n, i) => `<label><input type="checkbox" name="d${i}" ${p.days >> i & 1 ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <label class="inline" data-if="weekly">${tr('Times a week')}<input name="per_week" type="number" min="1" max="7" value="${p.freq === 'weekly' ? p.per_week : 3}"></label>
      <label class="inline" data-if="monthly">${tr('Times a month')}<input name="per_month" type="number" min="1" max="31" value="${p.freq === 'monthly' ? p.per_week : 4}"></label>
      <label class="inline" data-if="yearly">${tr('Year')}<select name="year">${years.map(y => `<option ${y === planYear ? 'selected' : ''}>${y}</option>`).join('')}</select></label></fieldset>
    <div class="grid2" data-if="amount">
      <label id="target-field"><span id="target-label">${tr('Goal')}</span><input name="target" type="number" inputmode="decimal" min="0.01" max="9999999" step="any" value="${target}"></label>
      <label id="unit-field">${tr('Unit')}<input name="unit" maxlength="16" list="units" value="${esc(v.unit)}"><datalist id="units">${UNITS.map(u => `<option value="${u}">`).join('')}</datalist></label>
      <label>${tr('The “+” button adds')}<input name="step" type="number" inputmode="decimal" min="0.01" max="9999999" step="any" value="${v.step}"></label></div>
    <p class="preview" id="preview" hidden></p>
    ${h && !yearly && !L.isTracked(h) ? `<fieldset><legend>${tr('Apply the new goal and frequency')}</legend>${seg('scope', { today: tr('From today'), all: tr('To the whole history') }, 'today')}</fieldset>` : ''}
    <label class="inline" data-if="plan">${tr`Tracking starts${dateField('start_date', v.start_date.replaceAll('-', '/'), { required: true })}`}</label>
    <label class="switch"><span>${tr('Show on the main screen<small>Hidden ones appear with the “Show all” link')}</small></span><input type="checkbox" role="switch" name="visible" ${v.hidden ? '' : 'checked'}></label>
    <p class="error" role="alert" hidden></p>
    <button class="btn primary wide">${h ? tr('Save') : tr('Add habit')}</button>
    ${h ? `<button type="button" class="btn plain" data-act="archive" data-h="${h.id}">${tr('Move to archive')}</button>` : ''}
  </form>`);
  const f = $('#editor', d);
  let opId = uuid(); // the same when retried after a dropped connection, so the habit isn't saved twice
  const get = () => {
    const x = Object.fromEntries(new FormData(f));
    return { ...x, type: x.type || h.type, target: +x.target, step: +x.step, year: +x.year, start: toIso(x.start_date) };
  };
  // a yearly goal only makes sense with an amount or time, and it has to start in the chosen year
  const startFor = x => { const a = `${x.year}-01-01`; return h ? x.start : x.start < a || x.start > `${x.year}-12-31` ? a : x.start; };
  const refresh = e => {
    let x = get();
    if (e?.target.name === 'freq' && x.freq === 'yearly' && x.type === 'check') { f.type.value = 'count'; x = get(); }
    if (e?.target.name === 'type' && x.type === 'check' && x.freq === 'yearly') { f.freq.value = 'daily'; x = get(); }
    if (e?.target.name === 'type' && x.type === 'time' && !f.step.value) f.step.value = 10;
    if (!h && e?.target.name === 'type') f.visible.checked = x.type !== 'bad'; // bad habits are hidden by default
    const tracked = L.isTracked(x), plain = x.type === 'check' || x.type === 'run';
    if (!h && e?.target.name === 'type' && L.isLogged(x)) { if (!f.step.value) f.step.value = 1; if (!f.unit.value) f.unit.value = tr('pcs'); }
    if (tracked && x.freq === 'yearly') { f.freq.value = 'daily'; x = get(); }
    f.querySelectorAll('[data-if]').forEach(el => { const k = el.dataset.if; el.hidden = k === 'amount' ? plain : k === 'plan' ? tracked : k === 'run' ? x.type !== 'run' : k !== x.freq; });
    $('#target-field', f).hidden = tracked;
    $('#better-hint', f).textContent = x.better === 'more' ? tr('Every new run is a plus, e.g. sauna or fasting.') : tr('Every ended run breaks a good streak, e.g. days without alcohol.');
    const hint = $('#type-hint', f);
    if (hint) hint.textContent = { check: tr("One tap and it's done."), count: tr('E.g. water, kilometers, push-ups.'), time: tr('E.g. reading in minutes, with a timer.'), tally: tr('E.g. coffees. No goal and no score: only how many, at what time and how it compares.'), bad: tr("E.g. cigarettes, beer. Every entry has a time and you see how long it's been since the last one."), run: tr('E.g. days without alcohol. You press start, the timer runs until you stop it, and the runs form a ranking.') }[x.type];
    $('#unit-field', f).hidden = x.type === 'time';
    f.target.required = !plain && !tracked;
    f.step.required = !plain;
    const y = x.freq === 'yearly', times = x.freq === 'monthly' ? +x.per_month : x.freq === 'weekly' ? +x.per_week : 0;
    if (times && x.type === 'count' && ['freq', 'type'].includes(e?.target.name) && !f.target.value) { f.target.value = 1; x = get(); }
    $('#target-label', f).textContent = y ? (x.type === 'time' ? tr('Goal for the year (hours)') : tr('Goal for the year'))
      : (times ? tr('Amount each time') : tr('Daily goal')) + (x.type === 'time' ? tr(' (minutes)') : '');
    if (y && ['freq', 'year', 'type'].includes(e?.target.name)) { f.start_date.value = startFor(x).replaceAll('-', '/'); checkDate(f.start_date); }
    const pre = $('#preview', f);
    pre.hidden = plain || tracked || !((y || times) && x.target > 0);
    if (!pre.hidden && times) {
      const one = amount({ type: x.type, unit: x.unit }, x.target), period = x.freq === 'monthly' ? tr('month|in') : tr('week|in');
      pre.textContent = tr`A time counts on a day when you reach ${one}. Goal: ${times} ${plural(times, 'such day', 'such days')} a ${period}.`
        + (x.type === 'count' && x.target > 1 && x.target === times ? ` ${tr`If you simply mean ${times} ${plural(times, 'time', 'times')} a ${period}, enter 1 in “Amount each time”.`}` : '');
    } else if (!pre.hidden) {
      const start = L.dn(startFor(get()) || `${x.year}-01-01`), end = L.firstOfMonth(x.year + 1, 0), m = L.monthOf(start);
      const from = Math.max(start, L.firstOfMonth(x.year, 0)), days = end - from;
      const next = L.firstOfMonth(x.year, m + 1), w = (next - from) / (next - L.firstOfMonth(x.year, m)) + 11 - m;
      const total = x.type === 'time' ? x.target * 60 : x.target;
      const fmt = n => { const r = up({ type: x.type }, n); return x.type === 'time' ? minutes(r) : num(r) + (x.unit ? ' ' + x.unit : ''); };
      const day = total / days, perDay = x.type === 'time' || day >= 20 ? fmt(Math.round(day)) : num(day, day < .1 ? 2 : 1) + (x.unit ? ' ' + x.unit : '');
      pre.textContent = days > 0 && m === 11 ? tr`About ${perDay} a day until the end of the year.` : days > 0 ? tr`Target: ${fmt(total / w)} a month, so about ${perDay} a day. It is recalculated every month from what is left.` : tr('The start date must be in the selected year.');
    }
  };
  f.addEventListener('input', refresh);
  refresh();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const x = get(), err = $('.error', f), btn = $('button.wide', f);
    const days = DAYS.reduce((m, _, i) => m | (f['d' + i].checked ? 1 << i : 0), 0);
    if (x.freq === 'days' && !days) { err.textContent = tr('Pick at least one day of the week.'); err.hidden = false; return; }
    const tracked = L.isTracked(x), check = x.type === 'check' || x.type === 'run';
    btn.disabled = true;
    try {
      await pushOnline({
        id: opId, t: 'habit.save', day: L.ds(today()), scope: x.scope || 'today', year: x.freq === 'yearly' ? x.year : undefined,
        habit: {
          id: h?.id, name: x.name, icon: x.icon, color: x.color, type: x.type, unit: check ? '' : x.type === 'time' ? 'min' : x.unit, step: check ? 1 : x.step, start_date: x.start, hidden: !f.visible.checked, more: x.type === 'run' && x.better === 'more',
          plan: { target: check || tracked ? 1 : x.freq === 'yearly' && x.type === 'time' ? x.target * 60 : x.target, freq: x.freq, days: days || 127, per_week: +(x.freq === 'monthly' ? x.per_month : x.per_week) || 7 },
        },
      });
      closeSheet();
      toast(h ? tr('Saved') : tr`Added: ${x.name}`);
    } catch (ex) { if (ex.rejected) opId = uuid(); err.textContent = ex.message; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); }
    btn.disabled = false;
  });
}

export const editorActions = {
  icon: el => { $('#editor').icon.value = el.dataset.i; },
  template: el => { const i = +el.dataset.i; if (!chosen.delete(i)) chosen.add(i); el.setAttribute('aria-pressed', chosen.has(i)); const b = $('[data-act="templates-add"]'); b.disabled = !chosen.size; b.textContent = tr('Add selected') + (chosen.size ? ` (${chosen.size})` : ''); },
  'templates-add': async el => {
    el.disabled = true;
    const day = L.ds(today());
    if (await attempt(() => pushOnline(...[...chosen].map(i => ({ t: 'habit.save', day, habit: { ...TEMPLATES[i], start_date: day } }))))) chosen.clear();
    else el.disabled = false;
  },
  archive: el => {
    const h = state.habits.find(x => x.id === +el.dataset.h), t = today();
    ask(tr`Archive ${h.name}?`, tr('It disappears from the day screen, but its history stays. You can restore it later.'), tr('Archive|verb'),
      () => pushOnline({ t: 'habit.archive', h: h.id, day: L.ds(L.isDone(h, t) ? t + 1 : t) }));
  },
};
