// Czyste obliczenia: daty, plany, serie i skuteczność. Bez DOM i bez sieci.
// Dni są liczbami całkowitymi (dni od 1970-01-01), żeby zmiana czasu niczego nie psuła.

export const EPS = 0.01;
const DAY_MS = 86400000;

export const dn = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY_MS;
export const ds = n => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const weekday = n => (n + 3) % 7;            // 0 = poniedziałek
export const monday = n => n - weekday(n);
export const utc = n => new Date(n * DAY_MS);       // do formatowania z timeZone: 'UTC'
export const yearOf = n => utc(n).getUTCFullYear();
export const monthOf = n => utc(n).getUTCMonth();
export const firstOfMonth = (y, m) => Date.UTC(y, m, 1) / DAY_MS;

/** Dzisiejszy dzień; dayStart = godzina, o której zaczyna się nowy dzień. */
export function todayNumber(dayStart = 0, now = new Date()) {
  // godzina z zegara, a nie odjęty czas: w dniu zmiany czasu doba ma 23 lub 25 godzin
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS - (now.getHours() < dayStart ? 1 : 0);
}

/** Plan nawyku w danym dniu albo null, gdy nawyk wtedy nie działał. */
export function planOn(h, n) {
  if (n < h.start) return null;
  let p = h.plans[0];
  for (const x of h.plans) if (x.fromN <= n) p = x;
  return p.active ? p : null;
}

/** Pierwszy dzień z danymi; dopisana historia może być starsza niż początek śledzenia. */
export const firstDay = h => { let n = h.start; for (const [day, e] of h.entries) if (day < n && e.value > 0) n = day; return n; };

export const isGoal = h => h.plans[0].freq === 'yearly';

const NONE = { value: 0, skipped: 0 };
export const entry = (h, n) => h.entries.get(n) || NONE;

/** Złe nawyki i liczniki przerwy mają własne statystyki i nie wchodzą do wyniku dnia ani rankingu. */
export const isTracked = h => h.type === 'bad' || h.type === 'run';

/** Czy tego dnia nawyk jest obowiązkowy (codzienny lub w wybrane dni). */
export function isDue(h, n) {
  const p = isTracked(h) ? null : planOn(h, n);
  return !!p && (p.freq === 'daily' || (p.freq === 'days' && (p.days >> weekday(n) & 1) === 1));
}

export function isDone(h, n) {
  const p = planOn(h, n), e = h.entries.get(n);
  if (n < h.start && h.type === 'check') return !!e && !e.skipped && e.value > 0; // historia sprzed początku śledzenia
  return !!p && p.freq !== 'yearly' && !!e && !e.skipped && e.value + EPS >= p.target;
}

export function progress(h, n) {
  const p = planOn(h, n), e = h.entries.get(n);
  return p && e && !e.skipped ? Math.min(1, (e.value + EPS) / p.target) * (e.value > 0 ? 1 : 0) : 0;
}

export function weekCount(h, n) {
  let c = 0;
  for (let d = monday(n), i = 0; i < 7; i++) if (isDone(h, d + i)) c++;
  return c;
}

/**
 * Rozliczenie nawyku "x razy w miesiącu" w miesiącu dnia n. Cel obowiązuje w pełnej wysokości od razu.
 * fair = false: zostało za mało dni (start pod koniec miesiąca, pominięcia, archiwum), więc brak wyniku nie psuje statystyk.
 */
export function monthInfo(h, n, today) {
  const mStart = firstOfMonth(yearOf(n), monthOf(n)), mEnd = firstOfMonth(yearOf(n), monthOf(n) + 1);
  let days = 0, count = 0, left = 0, times = 0, first = null, last = null;
  for (let d = Math.max(mStart, h.start); d < mEnd; d++) {
    const p = planOn(h, d), done = isDone(h, d);
    if (done) count++;
    if (p?.freq !== 'monthly') { if (done) days++; continue; }
    first ??= d;
    last = d;
    times = p.per_week;
    if (entry(h, d).skipped) continue;
    days++;
    if (!done && d >= today) left++;
  }
  if (first == null) return null;
  const need = Math.min(times, mEnd - mStart), done = count >= need;
  return { first, last, need, count, left, done, fair: done || (days >= need && last === mEnd - 1) };
}

export function sum(h, a, b) {
  let s = 0;
  for (let n = Math.max(a, h.start); n <= b; n++) s += h.entries.get(n)?.value || 0;
  return s;
}

/** Wynik dnia: tylko nawyki codzienne i w wybrane dni; tygodniowe, miesięczne i roczne mają własne liczniki. */
export function dayScore(habits, n) {
  let total = 0, done = 0, score = 0;
  const left = [];
  for (const h of habits) {
    if (!isDue(h, n) || entry(h, n).skipped) continue;
    total++;
    score += progress(h, n);
    if (isDone(h, n)) done++; else left.push(h);
  }
  return { total, done, left, score: total ? score / total : null };
}

/** Plan do porównania: trwający dzień nie robi straty, póki się nie skończy. */
export const fairPlan = (g, live) => g.plan - (live ? Math.max(0, g.target / (g.end - g.first) - g.today) : 0);

/**
 * Cel roczny na dzień n. Wymóg miesięczny dopasowuje się do wyniku: to, czego brakuje na początku
 * miesiąca, dzielone jest po równo na pozostałe miesiące. Niepełny pierwszy miesiąc waży mniej.
 */
export function goalInfo(h, n) {
  const p = planOn(h, n);
  if (!p || p.freq !== 'yearly') return null;
  const year = yearOf(n), month = monthOf(n);
  const first = Math.max(h.start, firstOfMonth(year, 0));
  const end = firstOfMonth(year + 1, 0);
  const mStart = firstOfMonth(year, month), mEnd = firstOfMonth(year, month + 1);
  const from = Math.max(first, mStart);

  const before = sum(h, first, mStart - 1);
  const monthSum = sum(h, from, n);
  const weight = (mEnd - from) / (mEnd - mStart);
  const monthNeed = Math.max(0, p.target - before) * weight / (weight + 11 - month);
  const today = entry(h, n).value;
  const total = before + monthSum;
  const elapsed = n - first + 1, length = end - first;
  return {
    year, month, target: p.target, total, monthSum, monthNeed, today, first, end,
    dayNeed: Math.max(0, monthNeed - (monthSum - today)) / (mEnd - n),
    left: mEnd - n, day: n, // dni do końca miesiąca razem z dniem n
    plan: p.target * elapsed / length,
    forecast: elapsed >= 7 ? total / elapsed * length : null,
    done: total + EPS >= p.target,
    monthDone: monthSum + EPS >= monthNeed,
    single: mEnd === end && before < EPS, // cały cel został na jeden miesiąc, więc wymóg i cel to to samo
  };
}

/**
 * Dzieli zakres na jednostki rozliczenia: dzień, tydzień (x razy w tygodniu) albo miesiąc (x razy w miesiącu, cel roczny).
 * got / exp to skuteczność. Trwający okres nie obniża wyniku, póki cel jest jeszcze osiągalny.
 */
export function units(h, a, b, today) {
  a = Math.max(a, h.start);
  b = Math.min(b, today);
  const out = [];
  if (a > b || isTracked(h)) return out;
  if (isGoal(h)) return goalUnits(h, a, b, today);

  for (let w = monday(a); w <= b; w += 7) {
    const from = Math.max(w, a), to = Math.min(w + 6, b);
    let last = null;
    for (let n = to; n >= from && !last; n--) last = planOn(h, n);
    if (!last) continue;

    if (last.freq !== 'weekly') {
      for (let n = from; n <= to; n++) {
        if (!isDue(h, n)) continue;
        const skipped = !!entry(h, n).skipped, done = isDone(h, n), pending = n === today && !done;
        out.push({ kind: 'd', start: n, end: n, done, pending, skipped, got: done ? 1 : 0, exp: skipped || pending ? 0 : 1 });
      }
      continue;
    }
    const running = b === today && w + 6 >= today;
    let days = 0, count = 0;
    for (let n = from; n <= (running ? w + 6 : to); n++) {
      if (!planOn(h, n) || entry(h, n).skipped) continue;
      days++;
      if (n <= to && isDone(h, n)) count++;
    }
    const need = last.per_week * days / 7;
    const done = days > 0 && count + EPS >= need;
    let exp = need;
    if (running) {
      const left = w + 6 - today + (isDone(h, today) ? 0 : 1);
      exp = Math.max(Math.min(count, need), need - left);
    }
    out.push({ kind: 'w', start: from, end: to, done, pending: running && !done && need - count <= w + 7 - today, skipped: days === 0, got: Math.min(count, exp), exp });
  }
  if (!h.plans.some(p => p.freq === 'monthly')) return out;
  return out.concat(monthUnits(h, a, b, today)).sort((x, y) => x.start - y.start);
}

/** Liczy się wynik całego miesiąca, z wagą części, która wpada w zakres: wpisy rzadko rozkładają się równo. */
function monthUnits(h, a, b, today) {
  const out = [];
  for (let n = firstOfMonth(yearOf(a), monthOf(a)); n <= b; n = firstOfMonth(yearOf(n), monthOf(n) + 1)) {
    const m = monthInfo(h, n, today);
    if (!m) continue;
    const start = Math.max(a, m.first), end = Math.min(b, m.last);
    if (start > end) continue;
    const running = m.last >= today;
    const part = (end - start + 1) / (Math.min(m.last, today) - m.first + 1);
    const exp = running ? Math.max(Math.min(m.count, m.need), m.need - m.left) : m.need;
    out.push({ kind: 'm', start, end, done: m.done, pending: running && !m.done && m.need - m.count <= m.left, skipped: !m.fair, got: m.fair ? Math.min(m.count, exp) * part : 0, exp: m.fair ? exp * part : 0 });
  }
  return out;
}

function goalUnits(h, a, b, today) {
  const out = [];
  for (let n = a; n <= b;) {
    const next = firstOfMonth(yearOf(n), monthOf(n) + 1), to = Math.min(next - 1, b);
    const g = goalInfo(h, to);
    if (g) {
      const mFrom = Math.max(g.first, firstOfMonth(g.year, g.month));
      const need = g.monthNeed * (to - n + 1) / (next - mFrom);  // część wymogu przypadająca na ten zakres
      const exp = (to - n + 1) / 7;                              // waga jak "raz w tygodniu"
      const got = need > 0 ? exp * Math.min(1, sum(h, n, to) / need) : exp;
      out.push({ kind: 'm', start: n, end: to, done: g.monthDone, pending: !g.monthDone && to === today, skipped: false, got, exp });
    }
    n = next;
  }
  return out;
}

/** Skuteczność w zakresie (0..1) albo null, gdy nie było czego rozliczać. */
export function rate(habits, a, b, today) {
  let got = 0, exp = 0;
  for (const h of [].concat(habits)) for (const u of units(h, a, b, today)) { got += u.got; exp += u.exp; }
  return exp > 0 ? Math.min(1, got / exp) : null;
}

/** Obecna i najdłuższa seria; kind: d = dni, w = tygodnie, m = miesiące. */
export function streaks(h, today) {
  let cur = 0, best = 0, kind = 'd';
  for (const u of units(h, h.start, today, today)) {
    if (u.skipped) continue;
    if (u.kind !== kind) { cur = best = 0; kind = u.kind; }
    if (u.done) best = Math.max(best, ++cur);
    else if (!u.pending) cur = 0;
  }
  return { cur, best, kind };
}

export function perfectDays(habits, a, b, today) {
  let count = 0, cur = 0, best = 0;
  for (let n = a; n <= Math.min(b, today); n++) {
    const s = dayScore(habits, n);
    if (!s.total) continue;
    if (s.done === s.total) { count++; best = Math.max(best, ++cur); } else if (n !== today) cur = 0;
  }
  return { count, cur, best };
}

/** Kubełki wykresu: dni do 31 dni, tygodnie do 120, dalej miesiące. */
export function buckets(a, b) {
  const len = b - a + 1, out = [];
  const kind = len <= 31 ? 'd' : len <= 120 ? 'w' : 'm';
  for (let n = a; n <= b;) {
    const end = kind === 'd' ? n : kind === 'w' ? monday(n) + 6 : firstOfMonth(yearOf(n), monthOf(n) + 1) - 1;
    out.push({ kind, start: n, end: Math.min(end, b) });
    n = end + 1;
  }
  return out;
}

// ---------- wpisy z godziną, złe nawyki i liczniki przerwy (czas w milisekundach) ----------

/** Wpisy nawyku od najnowszych: dodania z godziną, sesje timera i reszta sumy dnia, której godziny nie znamy (at = null). */
export function dayLog(h, sessions, a, b) {
  const rows = [
    ...h.events.map(e => ({ day: e.day, at: e.at, amount: e.amount })),
    ...sessions.filter(s => s.h === h.id).map(s => ({ day: s.day, at: s.started, amount: s.seconds / 60, seconds: s.seconds })),
  ].filter(r => r.day >= a && r.day <= b);
  const known = new Map();
  for (const r of rows) known.set(r.day, (known.get(r.day) || 0) + r.amount);
  for (const [day, e] of h.entries) {
    const rest = e.value - (known.get(day) || 0);
    if (day >= a && day <= b && rest > 0.05) rows.push({ day, at: null, amount: rest });
  }
  return rows.sort((x, y) => y.day - x.day || (y.at ?? 0) - (x.at ?? 0));
}

export const eventSum = (h, a, b) => h.events.reduce((s, e) => e.day >= a && e.day <= b ? s + e.amount : s, 0);

/** Przerwy między zdarzeniami złego nawyku w tej samej postaci co pomiary licznika; ostatnia trwa. */
export const gaps = h => h.events.map((e, i) => ({ started: e.at, ended: h.events[i + 1]?.at ?? null }));

/** Rekord, średnia i miejsce trwającego pomiaru wśród zakończonych. */
export function runInfo(runs, now) {
  const open = runs.find(r => r.ended == null) || null;
  const done = runs.filter(r => r.ended != null).map(r => ({ ...r, len: r.ended - r.started })).sort((a, b) => b.len - a.len);
  const cur = open ? Math.max(0, now - open.started) : 0;
  const better = done.filter(r => r.len > cur);
  return {
    open, done, cur, record: done[0]?.len ?? 0,
    avg: done.length ? done.reduce((s, r) => s + r.len, 0) / done.length : null,
    rank: better.length + 1, count: done.length + (open ? 1 : 0),
    recordAt: open && done.length ? open.started + done[0].len : null,          // kiedy padnie rekord
    nextAt: open && better.length > 1 ? open.started + better.at(-1).len : null, // kiedy awans o jedno miejsce
  };
}

/**
 * Lata od najnowszego. Pomiar liczy się raz, w roku startu (liczba, średnia, najdłuższy), a czas (total) dzieli się
 * między lata o północy w Sylwestra. carry: pomiar, który przeszedł z poprzedniego roku.
 */
export function runsByYear(runs, now) {
  const years = [], yearOfMs = ms => new Date(ms).getFullYear();
  if (!runs.length) return years;
  for (let y = yearOfMs(now), first = Math.min(...runs.map(r => yearOfMs(r.started))); y >= first; y--) {
    const a = new Date(y, 0, 1).getTime(), b = new Date(y + 1, 0, 1).getTime(), g = { year: y, count: 0, total: 0, best: 0, avg: 0, carry: null };
    let sum = 0;
    for (const r of runs) {
      const end = r.ended ?? now;
      if (r.started >= b || end < a) continue;
      g.total += Math.min(end, b) - Math.max(r.started, a);
      if (r.started < a) { if (end > a) g.carry = r; continue; }
      g.count++; sum += end - r.started; g.best = Math.max(g.best, end - r.started);
    }
    if (g.count) g.avg = sum / g.count;
    years.push(g);
  }
  return years;
}
