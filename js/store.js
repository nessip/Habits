// App state: a local copy plus a queue of changes. Works offline and sends the changes at the first opportunity.
import { dn, isLogged } from './logic.js';
import { tr, LANG } from './i18n.js';
import { GUEST, KEY } from './guest.js';

const DATA = 'habits.data', OP = 'habits.op.', OLD_QUEUE = 'habits.queue';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* no space left: memory still works */ } };

const empty = () => ({ rev: 0, habits: [], entries: {}, sessions: {}, events: {}, runs: {}, visits: {}, visitHours: {}, timer: null, prefs: { day_start: 0, sound: true, wake: true, notify: false } });
// Increase after every change in the data from the server. A copy saved by older code may have skipped new
// kinds of data and still moved the rev number forward, so everything has to be fetched again.
const FORMAT = 7;
let base = { ...empty(), ...(GUEST ? {} : read(DATA, {})) }; // a guest doesn't touch the data of an owner logged in to the same browser
const cached = base.rev > 0;
if (base.format !== FORMAT) Object.assign(base, { rev: 0, format: FORMAT });

// Every unsent change has its own key, so two open tabs don't overwrite each other's queue.
let queue = [];
const unsaved = new Set(); // changes kept only in memory when there was no space left
const opKey = op => OP + op.ts + '.' + op.id;
const stamp = () => Math.max(Date.now(), (queue.at(-1)?.ts || 0) + 1); // order of execution
const storedKeys = () => Object.keys(localStorage).filter(k => k.startsWith(OP));

function save(op) {
  try { localStorage.setItem(opKey(op), JSON.stringify(op)); } catch { unsaved.add(op.id); }
}
function drop(ops) {
  for (const op of ops) { try { localStorage.removeItem(opKey(op)); } catch { /* no access */ } unsaved.delete(op.id); }
  const ids = new Set(ops.map(o => o.id));
  queue = queue.filter(o => !ids.has(o.id));
}
/** Adds the changes saved by other tabs. */
function adopt() {
  if (GUEST) return false;
  const known = new Set(queue.map(o => o.id));
  let keys = [];
  try { keys = storedKeys(); } catch { /* no access */ }
  const added = keys.map(k => read(k, null)).filter(o => o && !known.has(o.id));
  if (added.length) queue = [...queue, ...added].sort((a, b) => a.ts - b.ts);
  return added.length > 0;
}
adopt();
for (const op of GUEST ? [] : read(OLD_QUEUE, [])) { // a queue saved by an older version
  if (queue.some(o => o.id === op.id)) continue;
  queue.push({ ...op, ts: stamp() });
  save(queue.at(-1));
}
if (!GUEST && !unsaved.size) try { localStorage.removeItem(OLD_QUEUE); } catch { /* no access */ }

let flying = null;

export const state = { habits: [], sessions: [], visits: new Map(), visitHours: [], timer: null, prefs: base.prefs, online: true, need: null, failed: false, loaded: cached, share: null, hours: true };

let onChange = () => {}, onReject = () => {};
export const listen = (change, reject) => { onChange = change; onReject = reject; };
export const pending = () => queue.filter(o => o.t !== 'visit').length;
export const uuid = () => crypto.randomUUID ? crypto.randomUUID()
  : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

/** Builds the view from the server data and the changes not sent yet. */
function build() {
  const byId = new Map();
  for (const h of base.habits) {
    byId.set(h.id, { ...h, start: dn(h.start_date), plans: h.plans.map(p => ({ ...p, fromN: dn(p.from) })), entries: new Map(), events: [], runs: [] });
  }
  for (const [key, [value, skipped]] of Object.entries(base.entries)) {
    const [id, day] = key.split('|');
    byId.get(+id)?.entries.set(+day, { value, skipped });
  }
  const sessions = new Map(Object.entries(base.sessions));
  const events = new Map(Object.entries(base.events)), runs = new Map(Object.entries(base.runs));
  const visits = new Map(Object.entries(base.visits).map(([d, n]) => [dn(d), n]));
  const visitHours = new Map(Object.entries(base.visitHours));
  let timer = base.timer, prefs = base.prefs;
  const add = (id, day, delta) => {
    const h = byId.get(id), n = dn(day);
    h?.entries.set(n, { value: Math.max(0, (h.entries.get(n)?.value || 0) + delta), skipped: 0 });
  };
  /** Same as trim_log() on the server: when the day total drops by cut, the newest timed entries lose the same amount. */
  const trim = (id, day, cut) => {
    const log = cut < 0.01 ? [] : [...events].filter(([k, [d, a]]) => d === day && a > 0 && +k.split('|')[0] === id);
    for (const [k, [, a]] of log.sort((x, y) => y[0].split('|')[1] - x[0].split('|')[1])) {
      if (cut < 0.01) return;
      const part = Math.min(a, cut);
      events.set(k, [day, a - part]);
      cut -= part;
    }
  };
  const valueOf = op => byId.get(op.h)?.entries.get(dn(op.day))?.value || 0;
  for (const op of queue) {
    const key = op.h + '|' + op.started;
    if (op.t === 'entry.add') {
      const before = valueOf(op);
      add(op.h, op.day, op.delta);
      if (op.at) events.set(op.h + '|' + op.at, [op.day, op.delta]);
      else trim(op.h, op.day, Math.min(before, -op.delta));
    }
    if (op.t === 'entry.set') {
      trim(op.h, op.day, valueOf(op) - op.value);
      byId.get(op.h)?.entries.set(dn(op.day), { value: op.value, skipped: op.skipped ? 1 : 0 });
    }
    if (op.t === 'timer.start') timer = { h: op.h, day: op.day, started: op.started };
    if (op.t === 'timer.stop') {
      if (timer?.started === op.started) timer = null;
      if (op.seconds > 0 && !sessions.has(key)) { sessions.set(key, [op.day, op.seconds]); add(op.h, op.day, op.seconds / 60); }
    }
    if (op.t === 'session.delete' && sessions.get(key)?.[1]) {
      const [day, sec] = sessions.get(key);
      sessions.set(key, [day, 0]);
      add(op.h, day, -sec / 60);
    }
    if (op.t === 'event.add') events.set(op.h + '|' + op.at, [op.day, op.amount]);
    if (op.t === 'event.delete') {
      const e = events.get(op.h + '|' + op.at);
      if (e?.[1] && !(byId.has(op.h) && isLogged(byId.get(op.h)))) add(op.h, e[0], -e[1]);
      events.delete(op.h + '|' + op.at);
    }
    if (op.t === 'run.start') runs.set(key, [null, 0]);
    if (op.t === 'run.stop' && runs.get(key)?.[0] === null) runs.set(key, [op.ended, 0]);
    if (op.t === 'run.save') { runs.delete(op.h + '|' + op.old); runs.set(key, [op.ended ?? null, 0]); }
    if (op.t === 'run.delete') runs.delete(key);
    if (op.t === 'habit.hide' && byId.has(op.h)) byId.get(op.h).hidden = op.hidden;
    if (op.t === 'visit') {
      visits.set(dn(op.day), (visits.get(dn(op.day)) || 0) + 1);
      const at = op.day + '|' + op.hour;
      if (op.hour != null) visitHours.set(at, (visitHours.get(at) || 0) + 1);
    }
    if (op.t === 'prefs') prefs = op.prefs;
  }
  for (const [k, [day, amount]] of events) {
    const [id, at] = k.split('|');
    if (amount > 0) byId.get(+id)?.events.push({ at: +at, day: dn(day), amount });
  }
  for (const [k, [ended, deleted]] of runs) {
    const [id, started] = k.split('|');
    if (!deleted) byId.get(+id)?.runs.push({ started: +started, ended });
  }
  for (const h of byId.values()) { h.events.sort((a, b) => a.at - b.at); h.runs.sort((a, b) => a.started - b.started); }
  state.habits = [...byId.values()];
  state.sessions = [...sessions].filter(([k, s]) => s[1] > 0 && byId.has(+k.split('|')[0]))
    .map(([k, [day, seconds]]) => ({ h: +k.split('|')[0], started: +k.split('|')[1], day: dn(day), seconds }))
    .sort((a, b) => b.started - a.started);
  state.timer = timer && byId.has(timer.h) ? timer : null;
  state.visits = visits;
  state.visitHours = [...visitHours].map(([k, count]) => ({ day: dn(k.split('|')[0]), hour: +k.split('|')[1], count }));
  state.prefs = prefs;
}
build();

export async function api(action, body = {}) {
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const payload = JSON.stringify(body);
    const res = await fetch('api.php?a=' + action, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Habits': '1', 'X-Habits-Lang': LANG },
      body: payload, signal: ctrl.signal, credentials: 'same-origin', keepalive: payload.length < 60000,
    });
    const data = await res.json();
    if (!res.ok) throw Object.assign(new Error(data.error || tr('Server error.')), { need: data.need, status: res.status });
    return data;
  } finally { clearTimeout(t); }
}

function merge(r) {
  if (r.full) Object.assign(base, { entries: {}, sessions: {}, events: {}, runs: {}, visits: {}, visitHours: {} });
  const ids = new Set(r.habits.map(h => h.id));
  for (const [h, day, value, skipped] of r.entries) base.entries[h + '|' + dn(day)] = [value, skipped];
  for (const [h, started, day, sec] of r.sessions) base.sessions[h + '|' + started] = [day, sec];
  for (const [h, at, day, amount] of r.events) base.events[h + '|' + at] = [day, amount];
  for (const [h, started, ended, deleted] of r.runs) base.runs[h + '|' + started] = [ended, deleted];
  for (const [day, n] of r.visits) base.visits[day] = n;
  for (const [day, hour, n] of r.visit_hours ?? []) base.visitHours[day + '|' + hour] = n;
  for (const map of [base.entries, base.sessions, base.events, base.runs]) for (const k in map) if (!ids.has(+k.split('|')[0])) delete map[k];
  Object.assign(base, { habits: r.habits, timer: r.timer, prefs: r.prefs, rev: r.rev });
}

/** A guest gets the whole dashboard or the news that nothing has changed. */
async function look() {
  try {
    const r = await api('public', { d: KEY, mark: state.mark, first: !state.loaded });
    if (!r.same) {
      // without hours the day totals of bad habits and counts are placed at noon, and the views show only days
      const noon = day => { const [y, m, d] = day.split('-'); return new Date(y, m - 1, d, 12).getTime(); };
      merge({ ...r, full: true, rev: 1, visits: [], timer: null, events: r.events.map(([h, at, day, amount]) => [h, at ?? noon(day), day, amount]) });
      Object.assign(state, { share: r.share, hours: r.share.hours, mark: r.mark });
      build();
    }
    Object.assign(state, { online: true, failed: false, error: null, need: null, loaded: true });
  } catch (e) {
    Object.assign(state, { need: e.need || null, error: e.status ? e.message : null, failed: true, online: !!e.status && e.status < 500 });
    if (e.need) { // turned off, expired or replaced: what was already on the screen goes away too
      base = empty();
      Object.assign(state, { loaded: false, share: null, mark: null });
      build();
    }
  }
  return !state.failed;
}

/** Sends the queue and fetches changes from other devices. Returns true on success. */
export async function sync() {
  if (GUEST) { await (flying ??= look().finally(() => { flying = null; })); onChange(); return !state.failed; }
  if (flying) { await flying; if (!queue.length) return state.online && !state.need; }
  if (flying) return flying;
  flying = (async () => {
    adopt();
    const ops = queue.slice(0, 500);
    try {
      const r = await api('sync', { ops, since: base.rev });
      merge(r);
      // an older response in this tab must not replace a newer one saved by another tab
      if (r.full || !(read(DATA, {}).rev > base.rev)) write(DATA, base);
      drop(ops);
      Object.assign(state, { online: true, failed: false, error: null, need: null, loaded: true });
      build();
      for (const [id, msg] of Object.entries(r.rejected)) onReject(id, msg);
      return true;
    } catch (e) {
      state.need = e.need || null;
      if (state.need === 'login') { // logged out remotely or by timeout: remove the data from the device, keep only the unsent changes
        localStorage.removeItem(DATA);
        base = { ...empty(), format: FORMAT };
        const kept = new Set(storedKeys()); // logging out in another tab may have cleared the queue
        queue = queue.filter(o => kept.has(opKey(o)) || unsaved.has(o.id));
        state.loaded = false;
        build();
      }
      state.failed = true;
      state.online = !!e.status && e.status < 500;
      state.error = e.status ? e.message : null;
      return false;
    }
  })();
  const ok = await flying;
  flying = null;
  onChange();
  if (ok && queue.length) return sync();
  return ok;
}

/** A change visible right away and sent in the background. */
export function push(...ops) {
  if (GUEST) return Promise.resolve(false);
  for (const o of ops) {
    queue.push({ id: uuid(), ...o, ts: stamp() });
    save(queue.at(-1));
  }
  build();
  onChange();
  return sync();
}

/** Changes to habits need a connection: without it nothing stays in the queue. */
export async function pushOnline(...ops) {
  if (GUEST) return;
  const first = stamp();
  ops = ops.map((o, i) => ({ id: uuid(), ...o, ts: first + i }));
  const errors = [], prev = onReject;
  onReject = (id, msg) => ops.some(o => o.id === id) ? errors.push(msg) : prev(id, msg);
  queue.push(...ops);
  try {
    let ok = await sync();
    if (ok && queue.some(o => ops.includes(o))) ok = await sync();
    if (!ok) throw new Error(state.error || tr("No connection. Try again when you're back online."));
    if (errors.length) throw Object.assign(new Error(errors[0]), { rejected: true });
  } finally {
    onReject = prev;
    drop(ops);
  }
}

export function wipe() {
  localStorage.removeItem(DATA);
  storedKeys().forEach(k => localStorage.removeItem(k));
  unsaved.clear();
  base = { ...empty(), format: FORMAT };
  queue = [];
  build();
}

// Another tab has added a change (show it right away) or has already sent it (fetch the result).
window.addEventListener('storage', e => {
  if (GUEST || !e.key?.startsWith(OP)) return;
  if (e.newValue === null) sync();
  else if (adopt()) { build(); onChange(); }
});

export const fresh = () => { base.rev = 0; return sync(); };
export const habit = id => state.habits.find(h => h.id === +id);
