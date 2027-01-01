// Public dashboards: managing the links in Settings. The server side is in lib/share.php and the guest's view in app.js.
import { state, api } from './store.js';
import { $, esc, icon, moment, num, plural, sheet, toast } from './ui.js';
import { dateField, toMs } from './dates.js';
import { sheetHead, attempt } from './app.js';
import { tr } from './i18n.js';

let list = [];
const DAY = 86400000;
const link = s => new URL('public.html?d=' + s.key, location.href).href;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const find = el => list.find(s => s.id === +el.dataset.id);
const call = async (action, body = {}) => { list = (await api(action, { tz: zone(), ...body })).shares; };

function status(s) {
  if (!s.habits.length) return tr('no habits, so the link shows nothing');
  if (!s.active) return tr('turned off');
  if (s.expired) return tr`expired ${moment(s.expires)}`;
  return s.expires ? tr`works until ${moment(s.expires)}` : tr('works with no end date');
}

function row(s) {
  const works = s.active && !s.expired && s.habits.length, names = s.habits.map(id => state.habits.find(h => h.id === id)).filter(Boolean);
  return `<li data-key="s${s.id}"><div class="sharehead"><span class="grow"><b>${esc(s.name)}</b><small>${names.map(h => `${esc(h.icon)} ${esc(h.name)}`).join(', ')}</small></span>
      <input type="checkbox" role="switch" data-act-change="share-active" data-id="${s.id}" aria-label="${tr`${esc(s.name)}: link turned on`}" ${s.active ? 'checked' : ''}></div>
    <small class="${works ? '' : 'error'}">${status(s)}</small>
    <small>${s.views ? tr`Opened ${num(s.views)} ${plural(s.views, 'time', 'times')}, last ${moment(s.last_view)}` : tr('Not opened yet')}</small>
    <div class="actions">${works ? `<button class="btn" data-act="share-copy" data-id="${s.id}">${tr('Copy link')}</button><a class="btn" href="${esc(link(s))}" target="_blank" rel="noopener">${tr('Preview')}</a>` : ''}<button class="btn" data-act="share-edit" data-id="${s.id}">${tr('Edit')}</button></div></li>`;
}

function listSheet() {
  sheet(`${sheetHead(tr('Public dashboards'))}<p class="muted">${tr('Anyone with the link sees the chosen habits without logging in. They can only look.')}</p>
    ${list.length ? `<ul class="shares">${list.map(row).join('')}</ul>` : ''}
    <button class="btn primary wide" data-act="share-new">${tr`${icon('plus')} New dashboard`}</button>`);
}

/** What the chosen habits give away. */
function warning(f) {
  const on = [...f.querySelectorAll('[name=habit]:checked')].map(i => state.habits.find(h => h.id === +i.value)).filter(Boolean), names = l => l.map(h => h.name).join(', ');
  const bad = on.filter(h => h.type === 'bad'), runs = on.filter(h => h.type === 'run'), out = [];
  if (bad.length) out.push(tr`This will make a bad habit public: ${names(bad)}.`);
  if (runs.length) out.push(tr`A long timer always shows the exact start and end times: ${names(runs)}.`);
  const el = $('.warn', f);
  el.textContent = out.join(' ');
  el.hidden = !out.length;
}

function editSheet(s) {
  const habits = state.habits.filter(h => !h.archived || s?.habits.includes(h.id)), now = Date.now();
  const until = [['', tr('No end date')], ['1', tr('1 day|expiry')], ['7', tr('7 days')], ['30', tr('30 days')], ['90', tr('90 days')], ['date', tr('Chosen date')]];
  sheet(`${sheetHead(s ? tr('Edit dashboard') : tr('New dashboard'))}<form class="form" data-form="share" ${s ? `data-id="${s.id}"` : ''}>
    <label>${tr('Name, visible to guests')}<input name="name" required maxlength="80" autocomplete="off" value="${esc(s?.name || '')}"></label>
    <fieldset><legend>${tr('Habits')}</legend><div class="sharepick">${habits.map(h => `<label class="switch"><span>${esc(h.icon)} ${esc(h.name)}${h.archived ? tr(' (archive)') : ''}</span><input type="checkbox" role="switch" name="habit" value="${h.id}" data-act-change="share-form" ${s?.habits.includes(h.id) ? 'checked' : ''}></label>`).join('')}</div></fieldset>
    <p class="warn" role="status" hidden></p>
    <label class="switch"><span>${tr('Show times of entries')}<small>${tr('Without them guests see only days and amounts')}</small></span><input type="checkbox" role="switch" name="hours" ${s?.hours ? 'checked' : ''}></label>
    <label>${tr('The link works for')}<select name="until" data-act-change="share-form">${until.map(([v, n]) => `<option value="${v}" ${v === (s?.expires ? 'date' : '') ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="untildate" ${s?.expires ? '' : 'hidden'}><label>${tr`Until${dateField('expires', moment(s?.expires || now + 30 * DAY), { time: true, min: moment(now + 60000) })}`}</label></div>
    <p class="error" role="alert" hidden></p>
    <button class="btn primary wide">${s ? tr('Save') : tr('Create link')}</button>
    ${s ? `<div class="actions"><button type="button" class="btn" data-act="share-relink" data-id="${s.id}">${tr('Replace link')}</button><button type="button" class="btn danger" data-act="share-delete" data-id="${s.id}">${tr('Delete dashboard')}</button></div>` : ''}</form>`);
  sync($('#sheet form'));
}

/** Warnings and the date field follow the choices; a hidden field must not block saving. */
function sync(f) {
  warning(f);
  const custom = f.until.value === 'date';
  $('.untildate', f).hidden = !custom;
  f.expires.disabled = !custom;
  f.expires.required = custom;
}

/** A question inside the sheet; afterwards the list comes back. */
function confirm(s, title, text, label, action) {
  sheet(`${sheetHead(esc(title))}<p>${esc(text)}</p><div class="actions"><button class="btn" data-act="shares">${tr('Cancel')}</button><button class="btn danger" data-act="share-do" data-id="${s.id}" data-do="${action}">${esc(label)}</button></div>`, 'small');
}

export async function shareSubmit(f, button) {
  const err = $('.error', f), until = f.until.value;
  button.disabled = true;
  err.hidden = true;
  try {
    await call('share_save', {
      ...(f.dataset.id ? { id: +f.dataset.id } : {}), name: f.elements.name.value, hours: f.hours.checked,
      habits: [...f.querySelectorAll('[name=habit]:checked')].map(i => +i.value),
      expires: !until ? null : until === 'date' ? toMs(f.expires.value) : Date.now() + until * DAY,
    });
    listSheet();
  } catch (e) {
    err.textContent = e.status ? e.message : tr('No connection. Try again.');
    err.hidden = false;
    button.disabled = false;
  }
}

/** For a click or a switch in the list: the button waits, and an error puts everything back. */
const run = async (el, fn) => {
  el.disabled = true;
  if (!await attempt(fn)) { el.disabled = false; if (el.type === 'checkbox') el.checked = !el.checked; }
};

export const shareActions = {
  shares: el => run(el, async () => { await call('shares'); listSheet(); el.disabled = false; }),
  'share-new': () => editSheet(),
  'share-edit': el => editSheet(find(el)),
  'share-form': el => sync(el.form),
  'share-active': el => run(el, async () => { await call('share_active', { id: +el.dataset.id, active: el.checked }); listSheet(); toast(find(el)?.active ? tr('Link turned on') : tr('Link turned off')); }),
  'share-copy': async el => {
    const url = link(find(el));
    try { await navigator.clipboard.writeText(url); toast(tr('Link copied')); } catch {
      const box = Object.assign(document.createElement('input'), { value: url, readOnly: true, className: 'sharelink' });
      el.replaceWith(box);
      box.select();
    }
  },
  'share-relink': el => { const s = find(el); confirm(s, tr`Replace the link to ${s.name}?`, tr('The current link stops working right away, and you get a new one to send.'), tr('Replace link'), 'share_new_link'); },
  'share-delete': el => { const s = find(el); confirm(s, tr`Delete ${s.name}?`, tr('The link stops working. Your habits and entries stay.'), tr('Delete dashboard'), 'share_delete'); },
  'share-do': el => run(el, async () => { await call(el.dataset.do, { id: +el.dataset.id }); listSheet(); toast(el.dataset.do === 'share_delete' ? tr('Dashboard deleted') : tr('New link is ready')); }),
};
