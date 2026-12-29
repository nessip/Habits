// Date and time field in the yyyy/mm/dd hh:mm format with its own calendar.
// The fields built into browsers show dates according to the browser language, and that can't be changed.
import * as L from './logic.js';
import { date, moment, icon, DAYS } from './ui.js';
import { tr } from './i18n.js';

const two = v => String(v).padStart(2, '0');

/** Tidies up and checks the typed text; null if it isn't a real date. Works without zeros too: 2026/5/3 8:05. */
export function readDate(text, time) {
  const m = /^\s*(\d{4})\D+(\d{1,2})\D+(\d{1,2})(?:\D+(\d{1,2})\D+(\d{1,2}))?\s*$/.exec(text);
  if (!m || (m[4] != null) !== time) return null;
  const day = `${m[1]}/${two(m[2])}/${two(m[3])}`;
  if (+m[1] < 2000 || +m[1] > 2099 || +m[2] < 1 || +m[2] > 12 || +m[4] > 23 || +m[5] > 59) return null;
  if (date(L.dn(day)) !== day) return null; // e.g. February 30
  return time ? `${day} ${two(m[4])}:${two(m[5])}` : day;
}
/** Field text to milliseconds, in the time zone of the device. */
export const toMs = text => { const [y, m, d, h, i] = text.split(/\D/).map(Number); return new Date(y, m - 1, d, h || 0, i || 0).getTime(); };
export const toIso = text => (readDate(text, false) || '').replaceAll('/', '-');

/** min and max have the same format as the value, so they can be compared as text. */
export function dateField(name, value, { time = false, min = '2000/01/01', max = '2099/12/31 23:59', required = false } = {}) {
  return `<span class="datefield"><input type="text" name="${name}" value="${value}" data-date="${time ? 'time' : 'day'}" data-min="${min}" data-max="${max}" ${required ? 'required' : ''}
    inputmode="numeric" autocomplete="off" maxlength="${time ? 16 : 10}" placeholder="${tr`yyyy/mm/dd${time ? tr(' hh:mm') : ''}`}"><button type="button" class="round" data-act="calendar" aria-label="${tr('Calendar')}" aria-expanded="false">${icon('calendar')}</button></span>`;
}

/** Checks the field and sets the error message; returns the tidied date or null. */
export function checkDate(el) {
  const time = el.dataset.date === 'time', v = readDate(el.value, time), { min, max } = el.dataset;
  el.setCustomValidity(!el.value.trim() ? '' : !v ? tr`Enter the date as yyyy/mm/dd${time ? tr(' hh:mm') : ''}, e.g. ${time ? moment(Date.now()) : moment(Date.now()).slice(0, 10)}`
    : v < min ? tr`${min} at the earliest` : v > max ? tr`${max} at the latest` : '');
  return v;
}

/** Slashes, the space and the colon are inserted while typing. */
function mask(text, time) {
  const size = time ? [4, 2, 2, 2, 2] : [4, 2, 2], sep = ['/', '/', ' ', ':'], parts = [''];
  for (const c of text) {
    const i = parts.length - 1, last = i === size.length - 1;
    if (/\d/.test(c)) {
      if (parts[i].length < size[i]) parts[i] += c;
    } else if (i && parts[i] && !last) parts[i] = two(parts[i]);
    if (parts[i].length === size[i] && !last) parts.push('');
  }
  return parts.map((p, i) => i ? sep[i - 1] + p : p).join('');
}

const field = e => e.target.matches?.('input[data-date]') ? e.target : null;
document.addEventListener('beforeinput', e => { // a digit typed inside a complete date replaces the next one, as in a regular date field
  const el = field(e);
  if (!el || e.inputType !== 'insertText' || !/^\d$/.test(e.data || '')) return;
  let at = el.selectionStart;
  if (at !== el.selectionEnd || at >= el.value.length || el.value.length < el.maxLength) return;
  e.preventDefault();
  if (/\D/.test(el.value[at])) at++;
  el.value = el.value.slice(0, at) + e.data + el.value.slice(at + 1);
  at += /\D/.test(el.value[at + 1] || '0') ? 2 : 1;
  el.setSelectionRange(at, at);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
document.addEventListener('input', e => {
  const el = field(e);
  if (!el) return;
  if (e.inputType?.startsWith('insert') && el.selectionStart === el.value.length) el.value = mask(el.value, el.dataset.date === 'time');
  checkDate(el);
}, true);
document.addEventListener('change', e => { const el = field(e), v = el && checkDate(el); if (v) el.value = v; }, true);

// ---------- calendar ----------

/** A month to pick from, rendered in box; pick(n) gets the day number. */
export function calendar(box, { view, selected, min, max, pick }) {
  const y = L.yearOf(view), m = L.monthOf(view), first = L.firstOfMonth(y, m), next = L.firstOfMonth(y, m + 1);
  const nav = (n, ic, name, off) => `<button type="button" class="round" data-view="${n}" aria-label="${name}" ${off ? 'disabled' : ''}>${icon(ic)}</button>`;
  let days = '';
  for (let n = first; n < next; n++) {
    days += `<button type="button" data-n="${n}" ${n === first ? `style="grid-column:${L.weekday(n) + 1}"` : ''} ${n === selected ? 'aria-current="date"' : ''} ${n < min || n > max ? 'disabled' : ''} aria-label="${date(n)}">${n - first + 1}</button>`;
  }
  box.innerHTML = `<div class="calhead">${nav(L.firstOfMonth(y, m - 1), 'left', tr('Previous month'), first <= min)}<b>${date(first).slice(0, 7)}</b>${nav(next, 'right', tr('Next month'), next > max)}</div>
    <div class="caldays">${DAYS.map(d => `<small>${d}</small>`).join('')}${days}</div>`;
  box.onclick = e => {
    const b = e.target.closest('button');
    if (b?.dataset.view) { calendar(box, { view: +b.dataset.view, selected, min, max, pick }); box.querySelector(`[aria-label="${b.getAttribute('aria-label')}"]`)?.focus(); }
    if (b?.dataset.n) pick(+b.dataset.n);
  };
}

/** Opens or closes the calendar below the field. */
export function toggleCalendar(btn) {
  const el = btn.parentNode.querySelector('input'), label = btn.closest('label'), old = label.nextElementSibling;
  btn.setAttribute('aria-expanded', !old?.matches('.calendar'));
  if (old?.matches('.calendar')) return old.remove();
  const box = document.createElement('div'), time = el.dataset.date === 'time';
  box.className = 'calendar';
  label.after(box);
  const { min, max } = el.dataset, now = moment(Date.now()), day = s => L.dn(s.slice(0, 10));
  const current = () => readDate(el.value, time);
  const put = v => {
    el.value = (v < min ? min : v > max ? max : v).slice(0, time ? 16 : 10);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    draw();
  };
  const draw = () => {
    const v = current(), month = document.createElement('div');
    box.replaceChildren(month);
    const start = v || (now > max ? max : now);
    calendar(month, { view: day(start), selected: v ? day(v) : null, min: day(min), max: day(max), pick: n => put(time ? `${date(n)} ${(current() || now).slice(11)}` : date(n)) });
    if (!time) return;
    const list = (count, value, name) => `<select aria-label="${name}">${[...Array(count)].map((_, i) => `<option ${two(i) === value ? 'selected' : ''}>${two(i)}</option>`).join('')}</select>`;
    const row = document.createElement('div');
    row.className = 'caltime';
    row.innerHTML = `<span>${tr`Time</span>${list(24, start.slice(11, 13), tr('Hour'))}<b>:</b>${list(60, start.slice(14, 16), tr('Minute'))}`}`;
    row.onchange = () => { const [h, i] = row.querySelectorAll('select'); put(`${(current() || now).slice(0, 10)} ${h.value}:${i.value}`); };
    box.append(row);
  };
  draw();
  box.scrollIntoView({ block: 'nearest' });
}
