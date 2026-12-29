// Dodawanie i edycja nawyku oraz ekran startowy z gotowymi propozycjami.
import { pushOnline, uuid, state } from './store.js';
import * as L from './logic.js';
import { $, esc, num, minutes, amount, plural, DAYS, toast, sheet, closeSheet } from './ui.js';
import { dateField, toIso, checkDate } from './dates.js';
import { today, active, attempt, ask, sheetHead, up } from './app.js';
import { tr } from './i18n.js';

const COLORS = { '#0a84ff': tr('niebieski'), '#30b0c7': tr('morski'), '#34c759': tr('zielony'), '#ffd60a': tr('żółty'), '#ff9f0a': tr('pomarańczowy'), '#ff375f': tr('różowy'), '#af52de': tr('fioletowy'), '#5e5ce6': tr('indygo') };
const ICONS = '💧 📖 🧘 💪 🏃 🚶 🐕 🚴 🏊 🤸 🥗 🍎 ☕ 💊 😴 ⏰ 🧹 🧠 ✍️ 🎸 🗣️ 💻 💰 🌱 🚬 🍺 🍷 🍬 🚭 📵 ⏳ 🙏 ❤️ 🎯 ⭐'.split(' ');
const UNITS = [tr('szt.'), 'ml', tr('szkl.'), 'km', tr('kroków'), tr('str.'), tr('powt.'), tr('zł')];

const T = (icon, name, color, type, target, unit, step, freq = 'daily', per_week = 7) => ({ icon, name, color, type, unit, step, plan: { target, freq, days: 127, per_week } });
const TEMPLATES = [
  T('💧', tr('Woda'), '#0a84ff', 'count', 2000, 'ml', 250), T('📖', tr('Czytanie'), '#af52de', 'time', 30, 'min', 10),
  T('🧘', tr('Medytacja'), '#30b0c7', 'time', 10, 'min', 5), T('💪', tr('Siłownia'), '#ff375f', 'check', 1, '', 1, 'weekly', 3),
  T('🥗', tr('Warzywa do obiadu'), '#34c759', 'check', 1, '', 1), T('🏃', tr('Bieganie'), '#ff9f0a', 'count', 5, 'km', 1, 'weekly', 3),
  T('🚶', tr('Spacer'), '#ffd60a', 'time', 30, 'min', 10), T('😴', tr('Sen przed 23'), '#5e5ce6', 'check', 1, '', 1),
];
const chosen = new Set();

export function templatesView() {
  return `<div class="welcome"><h1>${tr('Od czego zaczynasz?')}</h1><p class="muted">${tr('Wybierz gotowe nawyki albo utwórz własny. Cele i kolory zmienisz później.')}</p>
    <div class="chips">${TEMPLATES.map((t, i) => `<button class="chip" data-act="template" data-i="${i}" aria-pressed="${chosen.has(i)}" style="--c:${t.color}"><span class="emoji">${t.icon}</span>${t.name}</button>`).join('')}</div>
    <div class="actions"><button class="btn primary" data-act="templates-add" ${chosen.size ? '' : 'disabled'}>${tr`Dodaj wybrane${chosen.size ? ` (${chosen.size})` : ''}`}</button><button class="btn" data-act="new">${tr('Własny nawyk')}</button></div></div>`;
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
  const d = sheet(`${sheetHead(h ? tr('Edytuj nawyk') : tr('Nowy nawyk'))}
  <form class="form" id="editor">
    <label>${tr('Nazwa')}<input name="name" maxlength="80" required value="${esc(v.name)}" ${h ? '' : 'autofocus'}></label>
    <fieldset><legend>${tr('Ikona')}</legend><div class="icons">${ICONS.map(i => `<button type="button" data-act="icon" data-i="${i}" aria-label="${tr`Ikona ${i}`}">${i}</button>`).join('')}</div>
      <label class="inline">${tr('Inna emoji')}<input name="icon" maxlength="16" required value="${esc(v.icon)}"></label></fieldset>
    <fieldset><legend>${tr('Kolor')}</legend><div class="colors">${Object.entries(COLORS).map(([c, n]) => `<label style="--c:${c}"><input type="radio" name="color" value="${c}" aria-label="${n}" ${c === v.color ? 'checked' : ''}></label>`).join('')}</div></fieldset>
    ${h ? '' : `<fieldset><legend>${tr('Co śledzisz?')}</legend>${seg('type', { check: tr('Zrobione / nie'), count: tr('Ilość'), time: tr('Czas (timer)'), bad: tr('Zły nawyk'), run: tr('Licznik przerwy') }, v.type).replace('seg', 'seg wrap')}<p class="hint" id="type-hint"></p></fieldset>`}
    <fieldset data-if="run"><legend>${tr('Liczba pomiarów')}</legend>${seg('better', { less: tr('Im mniej, tym lepiej'), more: tr('Im więcej, tym lepiej') }, v.more ? 'more' : 'less').replace('seg', 'seg wrap')}<p class="hint" id="better-hint"></p></fieldset>
    <fieldset data-if="plan"><legend>${tr('Jak często?')}</legend>${h && yearly ? tr('<p class="muted">Cel roczny</p><input type="hidden" name="freq" value="yearly">')
      : seg('freq', { daily: tr('Codziennie'), days: tr('Wybrane dni'), weekly: tr('X razy w tyg.'), monthly: tr('X razy w mies.'), ...(h ? {} : { yearly: tr('Cel roczny') }) }, p.freq).replace('seg', 'seg wrap')}
      <div class="days" data-if="days">${DAYS.map((n, i) => `<label><input type="checkbox" name="d${i}" ${p.days >> i & 1 ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>
      <label class="inline" data-if="weekly">${tr('Ile razy w tygodniu')}<input name="per_week" type="number" min="1" max="7" value="${p.freq === 'weekly' ? p.per_week : 3}"></label>
      <label class="inline" data-if="monthly">${tr('Ile razy w miesiącu')}<input name="per_month" type="number" min="1" max="31" value="${p.freq === 'monthly' ? p.per_week : 4}"></label>
      <label class="inline" data-if="yearly">${tr('Rok')}<select name="year">${years.map(y => `<option ${y === planYear ? 'selected' : ''}>${y}</option>`).join('')}</select></label></fieldset>
    <div class="grid2" data-if="amount">
      <label id="target-field"><span id="target-label">${tr('Cel')}</span><input name="target" type="number" inputmode="decimal" min="0.01" max="9999999" step="any" value="${target}"></label>
      <label id="unit-field">${tr('Jednostka')}<input name="unit" maxlength="16" list="units" value="${esc(v.unit)}"><datalist id="units">${UNITS.map(u => `<option value="${u}">`).join('')}</datalist></label>
      <label>${tr('Przycisk „+” dodaje')}<input name="step" type="number" inputmode="decimal" min="0.01" max="9999999" step="any" value="${v.step}"></label></div>
    <p class="preview" id="preview" hidden></p>
    ${h && !yearly && !L.isTracked(h) ? `<fieldset><legend>${tr('Zmianę celu i częstotliwości licz')}</legend>${seg('scope', { today: tr('Od dziś'), all: tr('W całej historii') }, 'today')}</fieldset>` : ''}
    <label class="inline" data-if="plan">${tr`Początek śledzenia${dateField('start_date', v.start_date.replaceAll('-', '/'), { required: true })}`}</label>
    <label class="switch"><span>${tr('Pokazuj na ekranie głównym<small>Ukryte odsłania link „Pokaż wszystkie”')}</small></span><input type="checkbox" role="switch" name="visible" ${v.hidden ? '' : 'checked'}></label>
    <p class="error" role="alert" hidden></p>
    <button class="btn primary wide">${h ? tr('Zapisz') : tr('Dodaj nawyk')}</button>
    ${h ? `<button type="button" class="btn plain" data-act="archive" data-h="${h.id}">${tr('Przenieś do archiwum')}</button>` : ''}
  </form>`);
  const f = $('#editor', d);
  let opId = uuid(); // ten sam przy ponowieniu po zerwanym połączeniu, więc nawyk nie zapisze się dwa razy
  const get = () => {
    const x = Object.fromEntries(new FormData(f));
    return { ...x, type: h?.type || x.type, target: +x.target, step: +x.step, year: +x.year, start: toIso(x.start_date) };
  };
  // cel roczny ma sens tylko z ilością lub czasem, a jego start musi leżeć w wybranym roku
  const startFor = x => { const a = `${x.year}-01-01`; return h ? x.start : x.start < a || x.start > `${x.year}-12-31` ? a : x.start; };
  const refresh = e => {
    let x = get();
    if (e?.target.name === 'freq' && x.freq === 'yearly' && x.type === 'check') { f.type.value = 'count'; x = get(); }
    if (e?.target.name === 'type' && x.type === 'check' && x.freq === 'yearly') { f.freq.value = 'daily'; x = get(); }
    if (e?.target.name === 'type' && x.type === 'time' && !f.step.value) f.step.value = 10;
    if (e?.target.name === 'type') f.visible.checked = x.type !== 'bad'; // złe nawyki domyślnie ukryte
    const tracked = L.isTracked(x), plain = x.type === 'check' || x.type === 'run';
    if (e?.target.name === 'type' && x.type === 'bad') { if (!f.step.value) f.step.value = 1; if (!f.unit.value) f.unit.value = tr('szt.'); }
    if (tracked && x.freq === 'yearly') { f.freq.value = 'daily'; x = get(); }
    f.querySelectorAll('[data-if]').forEach(el => { const k = el.dataset.if; el.hidden = k === 'amount' ? plain : k === 'plan' ? tracked : k === 'run' ? x.type !== 'run' : k !== x.freq; });
    $('#target-field', f).hidden = tracked;
    $('#better-hint', f).textContent = x.better === 'more' ? tr('Każdy kolejny pomiar to plus, np. sauna albo post.') : tr('Każdy koniec pomiaru to przerwanie dobrej passy, np. bez alkoholu.');
    const hint = $('#type-hint', f);
    if (hint) hint.textContent = { check: tr('Jedno kliknięcie i gotowe.'), count: tr('Np. woda, kilometry, pompki.'), time: tr('Np. czytanie w minutach, z timerem.'), bad: tr('Np. papierosy, piwo. Każdy wpis ma godzinę i widać czas od ostatniego.'), run: tr('Np. dni bez alkoholu. Klikasz start, licznik leci aż do stopu, a pomiary tworzą ranking.') }[x.type];
    $('#unit-field', f).hidden = x.type === 'time';
    f.target.required = !plain && !tracked;
    f.step.required = !plain;
    const y = x.freq === 'yearly', times = x.freq === 'monthly' ? +x.per_month : x.freq === 'weekly' ? +x.per_week : 0;
    if (times && x.type === 'count' && ['freq', 'type'].includes(e?.target.name) && !f.target.value) { f.target.value = 1; x = get(); }
    $('#target-label', f).textContent = y ? (x.type === 'time' ? tr('Cel na rok (godziny)') : tr('Cel na rok'))
      : (times ? tr('Ilość na jeden raz') : tr('Cel dzienny')) + (x.type === 'time' ? tr(' (minuty)') : '');
    if (y && ['freq', 'year', 'type'].includes(e?.target.name)) { f.start_date.value = startFor(x).replaceAll('-', '/'); checkDate(f.start_date); }
    const pre = $('#preview', f);
    pre.hidden = plain || tracked || !((y || times) && x.target > 0);
    if (!pre.hidden && times) {
      const one = amount({ type: x.type, unit: x.unit }, x.target), period = x.freq === 'monthly' ? tr('miesiącu') : tr('tygodniu');
      pre.textContent = tr`Raz zalicza się w dniu, w którym uzbierasz ${one}. Cel: ${times} ${plural(times, 'taki dzień', 'takie dni', 'takich dni')} w ${period}.`
        + (x.type === 'count' && x.target > 1 && x.target === times ? ` ${tr`Jeśli chodzi po prostu o ${times} ${plural(times, 'raz', 'razy', 'razy')} w ${period}, w polu „Ilość na jeden raz” wpisz 1.`}` : '');
    } else if (!pre.hidden) {
      const start = L.dn(startFor(get()) || `${x.year}-01-01`), end = L.firstOfMonth(x.year + 1, 0), m = L.monthOf(start);
      const from = Math.max(start, L.firstOfMonth(x.year, 0)), days = end - from;
      const next = L.firstOfMonth(x.year, m + 1), w = (next - from) / (next - L.firstOfMonth(x.year, m)) + 11 - m;
      const total = x.type === 'time' ? x.target * 60 : x.target;
      const fmt = n => { const r = up({ type: x.type }, n); return x.type === 'time' ? minutes(r) : num(r) + (x.unit ? ' ' + x.unit : ''); };
      const day = total / days, perDay = x.type === 'time' || day >= 20 ? fmt(Math.round(day)) : num(day, day < .1 ? 2 : 1) + (x.unit ? ' ' + x.unit : '');
      pre.textContent = days > 0 && m === 11 ? tr`Do końca roku ok. ${perDay} dziennie.` : days > 0 ? tr`Wymóg: ${fmt(total / w)} na miesiąc, czyli ok. ${perDay} dziennie. Co miesiąc przeliczy się według tego, ile zostało.` : tr('Data startu musi być w wybranym roku.');
    }
  };
  f.addEventListener('input', refresh);
  refresh();
  f.addEventListener('submit', async e => {
    e.preventDefault();
    const x = get(), err = $('.error', f), btn = $('button.wide', f);
    const days = DAYS.reduce((m, _, i) => m | (f['d' + i].checked ? 1 << i : 0), 0);
    if (x.freq === 'days' && !days) { err.textContent = tr('Wybierz przynajmniej jeden dzień tygodnia.'); err.hidden = false; return; }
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
      toast(h ? tr('Zapisano') : tr`Dodano: ${x.name}`);
    } catch (ex) { if (ex.rejected) opId = uuid(); err.textContent = ex.message; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); }
    btn.disabled = false;
  });
}

export const editorActions = {
  icon: el => { $('#editor').icon.value = el.dataset.i; },
  template: el => { const i = +el.dataset.i; if (!chosen.delete(i)) chosen.add(i); el.setAttribute('aria-pressed', chosen.has(i)); const b = $('[data-act="templates-add"]'); b.disabled = !chosen.size; b.textContent = tr('Dodaj wybrane') + (chosen.size ? ` (${chosen.size})` : ''); },
  'templates-add': async el => {
    el.disabled = true;
    const day = L.ds(today());
    if (await attempt(() => pushOnline(...[...chosen].map(i => ({ t: 'habit.save', day, habit: { ...TEMPLATES[i], start_date: day } }))))) chosen.clear();
    else el.disabled = false;
  },
  archive: el => {
    const h = state.habits.find(x => x.id === +el.dataset.h), t = today();
    ask(tr`Zarchiwizować: ${h.name}?`, tr('Zniknie z ekranu dnia, a historia zostanie. Możesz go później przywrócić.'), tr('Archiwizuj'),
      () => pushOnline({ t: 'habit.archive', h: h.id, day: L.ds(L.isDone(h, t) ? t + 1 : t) }));
  },
};
