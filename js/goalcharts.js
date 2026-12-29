// Yearly goal: ahead or behind the plan, the path to the goal, the month strip, month to month, the sky of entries and scenarios.
import { state } from './store.js';
import * as L from './logic.js';
import { esc, num, plural, amount, bar, date, longDate, moment, pickers, MONTHS, MONTHS_LONG } from './ui.js';
import { card, width } from './stats.js';
import { goalBox } from './app.js';
import { svg, text, line, dot, key, nearest, f1 } from './runcharts.js';
import { axisFmt, days, dotted, facet, mean, range, round, show, small, stepOf } from './habitcharts.js';
import { tr } from './i18n.js';

const signed = (h, v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${show(h, Math.abs(v))}`;
const percent = v => `${num(Math.abs(v) * 100, Math.abs(v) < .1 ? 1 : 0)}%`;
/** Change compared with the previous value: ▲ 12%. */
const change = (now, before) => { const d = before > 0 ? Math.round((now / before - 1) * 100) : null; return d == null ? '–' : d ? `${d > 0 ? '▲ +' : '▼ −'}${num(Math.abs(d))}%` : tr('no change'); };

/** Years in which the habit had a yearly goal, oldest first. */
export function goalYears(h, t) {
  const out = [];
  for (let y = L.yearOf(h.start); y <= L.yearOf(t); y++) if (L.goalInfo(h, lastDay(y, t))) out.push(y);
  return out;
}
const lastDay = (y, t) => Math.min(t, L.firstOfMonth(y + 1, 0) - 1);

/** Shared numbers of the year: running total, plan and months. */
function yearFacts(h, y, t) {
  const day = lastDay(y, t), g = L.goalInfo(h, day), len = g.end - g.first, list = range(g.first, day);
  let s = 0;
  const value = n => L.entry(h, n).value, cum = list.map(n => s += value(n)), at = n => cum[n - g.first] ?? 0, plan = n => g.target * (n - g.first + 1) / len;
  const months = range(L.monthOf(g.first), 11).map(m => {
    const a = Math.max(g.first, L.firstOfMonth(y, m)), end = L.firstOfMonth(y, m + 1) - 1, b = Math.min(end, day);
    if (a > day) return { m, a, end, ahead: true };
    const info = L.goalInfo(h, b), own = range(a, b), active = own.filter(n => value(n) > 0), top = active.reduce((x, n) => x == null || value(n) > value(x) ? n : x, null);
    return { m, a, b, end, sum: info.monthSum, need: info.monthNeed, done: info.monthDone, active, top, daily: info.monthSum / own.length, spare: at(b) - (b === t ? L.fairPlan(info, true) : plan(b)), running: b < end };
  });
  // what is still missing, spread over the months to come
  const now = months.findLast(m => !m.ahead), ahead = months.filter(m => m.ahead), rest = Math.max(0, g.target - (g.total - now.sum) - Math.max(now.sum, now.need));
  for (const m of ahead) m.need = rest / ahead.length;
  return { h, y, day, g, len, list, value, cum, at, plan, months, live: day === t, reached: list.find(n => at(n) + L.EPS >= g.target) ?? null };
}

/** Daily average of the last k full days; today counts only when there are no other days. */
const pace = (f, k) => { const b = f.day > f.g.first && f.live ? f.day - 1 : f.day, a = Math.max(f.g.first, b - k + 1); return mean(range(a, b).map(f.value)); };

// ---------- numbers below the goal ----------

function numbers(f) {
  const { h, g, day, len } = f, plan = L.fairPlan(g, f.live), diff = Math.round(g.total - plan), per = g.target / len, left = g.end - day, out = [];
  if (g.done) {
    const early = g.end - 1 - f.reached;
    out.push(facet(tr('Goal reached on'), date(f.reached), early ? tr`${days(early)} before the end of the year` : tr('on the last day of the year')));
  } else {
    out.push(facet(diff >= 0 ? tr('Ahead') : tr('Behind plan'), diff ? esc(signed(h, diff)) : tr('exactly on plan'), diff && plan ? tr`${percent(diff / plan)} ${diff > 0 ? tr('above') : tr('below')} plan` : ''));
    const d = Math.floor(Math.abs(diff) / per);
    if (diff) out.push(facet(diff >= 0 ? tr('Days ahead') : tr('Days to catch up'), d ? days(d) : tr('less than a day'), tr('converted to days of the plan')));
    if (f.live) out.push(facet(tr('Needed per day'), esc(show(h, round((g.target - g.total) / left))), tr`at the start: ${esc(show(h, round(per)))}`));
  }
  if (f.live && f.list.length > 7 && left > 1) out.push(facet(tr('Forecast for the end of the year'), esc(show(h, Math.round(g.total + pace(f, 30) * (left - 1)))), tr('based on the last 30 days')));
  return `<ul class="facets goalfacts">${out.join('')}</ul>`;
}

// ---------- charts ----------

/** Axis of months or, for a short goal, of days. */
function timeAxis(f, x, H) {
  if (f.len > 62) return f.months.filter((_, i) => !small() || i % 2 === 0).map(m => text((x(m.a) + x(m.end + 1)) / 2, H - 6, MONTHS[m.m])).join('');
  const step = Math.ceil(f.len / (small() ? 7 : 16));
  return range(f.g.first, f.g.end - 1).filter(n => (n - f.g.first) % step === 0).map(n => text(x(n + .5), H - 6, date(n).slice(8))).join('');
}

/** Running total, plan, forecast, marks at every quarter of the goal and the previous year. */
function road(f, before) {
  const { h, g, day } = f, W = width(true), H = small() ? 280 : 340, left = 52, right = 20, top = 28, bottom = 26;
  const speed = pace(f, 30), show30 = f.live && f.list.length > 7 && g.end - day > 1 && speed > 0, finish = g.total + speed * (g.end - 1 - day);
  const peak = Math.max(g.target, g.total, show30 ? Math.min(finish, g.target * 1.5) : 0), step = stepOf(h, peak), roof = Math.ceil(peak / step - 1e-9) * step, fmt = axisFmt(h, roof);
  const x = n => left + (W - left - right) * (n - g.first) / f.len, y = v => top + (H - top - bottom) * (1 - Math.min(v, roof) / roof);
  let s = '';
  for (let v = 0; v <= roof + 1e-9; v += step) s += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, fmt(v), 'end');
  s += timeAxis(f, x, H);
  // the previous year day by day; February 29 shifts it by one day at most
  const old = n => before.at(Math.min(before.day, before.g.first + n - g.first)), shift = before && before.g.first - L.firstOfMonth(before.y, 0) === g.first - L.firstOfMonth(f.y, 0);
  if (shift) s += `<path class="ghost" d="M${range(g.first, g.end - 1).map(n => `${f1(x(n + 1))} ${f1(y(old(n)))}`).join('L')}"/>`;
  s += line(x(g.first), y(0), x(g.end), y(g.target), 'ref');
  if (show30) { const hit = finish > roof ? day + 1 + (roof - g.total) / speed : g.end; s += line(x(day + 1), y(g.total), x(hit), y(Math.min(finish, roof)), 'guess'); }
  const d = `M${f1(x(g.first))} ${f1(y(0))}` + f.list.map(n => `L${f1(x(n + 1))} ${f1(y(f.at(n)))}`).join('');
  s += `<path class="area" d="${d}V${y(0)}z"/><path class="line" d="${d}"/>`;
  let rings = '', marks = '';
  const steps = [.25, .5, .75, 1].map(p => ({ p, n: f.list.find(n => f.at(n) + L.EPS >= g.target * p) })).filter(q => q.n != null).filter((q, i, a) => a[i + 1]?.n !== q.n);
  for (const { p, n } of steps) { const px = x(n + 1), py = y(f.at(n)); rings += dot(px, py, 4.5); marks += text(Math.min(W - right - 16, Math.max(left + 18, px - 14)), py - 11, `${p * 100}%`, 'middle', 'reflabel'); }
  s += `<path class="rings" d="${rings}"/>${marks}`;
  if (f.live) s += `<path class="nowdot" d="${dot(x(day + 1), y(g.total), 5)}"/>`;
  pickers.set('road', px => {
    if (px < left || px > W - right + 8) return null;
    const n = Math.min(g.end - 1, Math.max(g.first, Math.ceil(g.first + (px - left) / (W - left - right) * f.len) - 1)), mine = n <= day, guess = g.total + speed * (n - day);
    if (!mine && !show30) return { x: x(n + 1), y: y(f.plan(n)), d: dot(x(n + 1), y(f.plan(n)), 5), tip: tr`${longDate(n)}
plan: ${show(h, Math.round(f.plan(n)))}` };
    const v = mine ? f.at(n) : guess, q = steps.find(q => q.n === n);
    return { x: x(n + 1), y: y(v), d: dot(x(n + 1), y(v), 5), tip: tr`${longDate(n)}
${mine ? tr('total') : tr('forecast')}: ${show(h, Math.round(v))}
plan: ${show(h, Math.round(f.plan(n)))}${shift ? `\n${before.y}: ${show(h, Math.round(old(n)))}` : ''}${q ? tr`
${q.p * 100}% of the goal` : ''}` };
  });
  return card(tr('Road to the goal'), steps.length ? tr('White circles mark the days when you completed another quarter of the goal') : tr('Running total against the plan, which is the goal spread evenly over every day'), svg('road', W, H, tr('Running total, plan and forecast'), s)
    + `<p class="keys">${key('k-own', tr('total'))}${key('k-dash', 'plan')}${show30 ? key('k-guess', tr('forecast from the last 30 days')) : ''}${shift ? key('k-ghost', before.y) : ''}</p>`, 'wide');
}

/** How much ahead of or behind the plan, day by day. */
function spare(f) {
  if (f.list.length < 5) return '';
  const { h, g, day } = f, W = width(true), H = small() ? 230 : 260, left = 58, right = 20, top = 16, bottom = 26;
  const v = f.list.map(n => f.at(n) - (n === day ? L.fairPlan(g, f.live) : f.plan(n))), hi = Math.max(0, ...v), lo = Math.min(0, ...v), step = stepOf(h, Math.max(1, hi - lo)), y1 = Math.ceil(hi / step) * step, y0 = Math.floor(lo / step) * step, fmt = axisFmt(h, Math.max(y1, -y0));
  const x = n => left + (W - left - right) * (n - g.first) / f.list.length, y = q => top + (H - top - bottom) * (y1 - q) / (y1 - y0);
  let s = '';
  for (let q = y0; q <= y1 + 1e-9; q += step) s += line(left, y(q), W - right, y(q)) + text(left - 8, y(q) + 4, (q > 0 ? '+' : q < 0 ? '−' : '') + fmt(Math.abs(q)), 'end');
  const every = Math.ceil(f.list.length / Math.max(2, Math.floor((W - left) / 110)));
  f.list.forEach((n, i) => { if ((f.list.length - 1 - i) % every === 0) s += text(Math.max(left + 32, Math.min(W - 36, x(n + 1))), H - 6, date(n)); });
  const d = `M${f1(x(g.first))} ${f1(y(0))}` + f.list.map((n, i) => `L${f1(x(n + 1))} ${f1(y(v[i]))}`).join(''), zero = y(0);
  s += `<clipPath id="spare-up"><rect x="0" y="0" width="${W}" height="${f1(zero)}"/></clipPath><clipPath id="spare-down"><rect x="0" y="${f1(zero)}" width="${W}" height="${f1(H - zero)}"/></clipPath>`;
  for (const side of ['up', 'down']) s += `<g clip-path="url(#spare-${side})" class="${side}"><path class="fill" d="${d}V${f1(zero)}z"/><path class="edge" d="${d}"/></g>`;
  s += line(left, zero, W - right, zero, 'zero') + `<path class="nowdot" d="${dot(x(day + 1), y(v.at(-1)), 4.5)}"/>`;
  pickers.set('spare', px => {
    if (px < left) return null;
    const i = Math.max(0, Math.min(v.length - 1, Math.ceil((px - left) / (W - left - right) * v.length) - 1)), n = f.list[i];
    return { x: x(n + 1), y: y(v[i]), d: dot(x(n + 1), y(v[i]), 5), tip: tr`${longDate(n)}
${signed(h, Math.round(v[i]))} (${v[i] < 0 ? '−' : '+'}${percent(v[i] / f.plan(n))})
that day: ${show(h, round(f.value(n)))}` };
  });
  const up = v.filter(q => q >= 0).length, top1 = v.indexOf(Math.max(...v));
  return card(tr('Ahead or behind plan'), tr`Above the line you're ahead, below it you're behind. Above plan: <b class="white">${num(up)} of ${num(v.length)} days</b>${v[top1] >= 1 ? tr`, furthest ahead by ${esc(show(h, Math.round(v[top1])))} on ${date(f.list[top1])}` : ''}.`, svg('spare', W, H, tr('Difference between the result and the plan'), s), 'wide');
}

/** Months as strips made of days; the line marks the required amount. */
function monthTape(f) {
  if (f.months.length < 2) return '';
  const { h, months, value } = f, all = f.list.map(value).filter(v => v > 0).sort((a, b) => a - b);
  if (!all.length) return '';
  const q = p => all[Math.min(all.length - 1, Math.floor(all.length * p))], marks = [...new Set([.25, .5, .75, .95].map(q))].filter(v => v > all[0]);
  const W = width(true), left = 44, right = small() ? 66 : 84, row = small() ? 26 : 28, tall = row - 8, H = months.length * row + 4, peak = Math.max(...months.map(m => Math.max(m.sum || 0, m.need)));
  const x = v => left + (W - left - right) * v / peak, paths = Array(5).fill(''), cells = [];
  let s = '', needs = '';
  months.forEach((m, i) => {
    const y = i * row + 2, on = f.live && m.running;
    s += `<rect class="lane" x="${left}" y="${y}" width="${f1(W - left - right)}" height="${tall}"/>` + text(left - 8, y + tall / 2 + 4, MONTHS[m.m], 'end', on ? 'axis strong' : 'axis');
    needs += `<path class="${m.ahead ? 'need ahead' : 'need'}" d="M${f1(x(m.need))} ${y - 2}v${tall + 4}"/>`;
    if (m.ahead) return;
    let sum = 0;
    for (const n of m.active) {
      const v = value(n), xa = x(sum), w = Math.max(.6, x(sum + v) - xa - 1), d = `M${xa.toFixed(2)} ${y}h${w.toFixed(2)}v${tall}h${(-w).toFixed(2)}z`;
      sum += v;
      paths[marks.filter(k => v >= k).length] += d;
      cells.push({ i, a: xa, b: x(sum), y, d, tip: tr`${longDate(n)}
${show(h, round(v))}
from the start of the month: ${show(h, round(sum))}` });
    }
    s += text(W, y + tall / 2 + 4, h.type === 'time' ? axisFmt(h, 300)(m.sum) : num(m.sum), 'end', on ? 'axis strong' : 'axis');
  });
  s += paths.map((d, i) => d && `<path class="cell l${i}" d="${d}"/>`).join('') + needs;
  pickers.set('goaltape', (px, py) => {
    const i = Math.floor(py / row), m = months[i], c = cells.find(c => c.i === i && px >= c.a && px <= c.b);
    if (c) return { x: (c.a + c.b) / 2, y: c.y, d: c.d, tip: c.tip };
    return m && Math.abs(px - x(m.need)) < 14 ? { x: x(m.need), y: i * row + 2, d: '', tip: `${MONTHS_LONG[m.m]}\n${m.ahead ? tr('expected target') : tr('target')}: ${show(h, Math.ceil(m.need - 1e-6))}` } : null;
  });
  let half = 0, k = 0;
  for (const v of [...all].reverse()) { if (half >= f.g.total / 2) break; half += v; k++; }
  const names = [tr`below ${num(marks[0] ?? 0)}`, ...marks.map(v => tr`from ${num(v)}`)], u = h.type === 'time' ? 'min' : h.unit;
  return card(tr('Month tape'), tr`Every segment is one day: the wider and brighter, the more you did. The line is the month's target.${all.length >= 10 ? ` ${tr`Half of the total ${plural(k, 'came from', 'came from')} your <b class="white">${num(k)} ${plural(k, 'best day', 'best days')}</b> out of ${num(all.length)}.`}` : ''}`,
    svg('goaltape', W, H, tr('Days of each month against the target'), s) + (marks.length ? `<p class="keys">${names.map((n, i) => key(`l${i}`, esc(`${n} ${u}`))).join('')}</p>` : ''), 'wide');
}

/** Month-to-month table; the change is based on the daily average, so an incomplete month can be compared too. */
function monthTable(f) {
  const list = f.months.filter(m => !m.ahead), { h } = f;
  if (list.length < 2) return '';
  const val = v => esc(show(h, round(v)));
  const rows = list.map((m, i) => {
    const gap = m.sum - m.need, late = m.running && f.live && gap < 0;
    return `<tr><td>${MONTHS_LONG[m.m]}${m.running && f.live ? tr(' <small class="muted">in progress</small>') : ''}</td><td><b>${val(m.sum)}</b></td><td>${esc(show(h, Math.ceil(m.need - 1e-6)))}</td><td class="${m.done ? 'good' : late ? '' : 'poor'}">${esc(signed(h, m.done ? Math.floor(gap + 1e-6) : -Math.ceil(-gap - 1e-6)))}</td><td>${val(m.daily)}</td><td>${i ? change(m.daily, list[i - 1].daily) : '–'}</td><td>${tr`${m.active.length} of ${m.b - m.a + 1}`}</td><td>${m.top == null ? '–' : `${val(f.value(m.top))} <small class="muted">${date(m.top).slice(5)}</small>`}</td><td>${esc(signed(h, Math.round(m.spare)))}</td></tr>`;
  }).reverse();
  const full = list.filter(m => !(m.running && f.live)), top = full.reduce((a, m) => !a || m.daily > a.daily ? m : a, null);
  return card(tr('Month by month'), tr`The change compares the daily average with the previous month.${top && full.length > 1 && top.sum ? ` ${tr`Strongest month: <b class="white">${MONTHS_LONG[top.m]}</b>, ${dotted(tr`${val(top.daily)} a day`)}`}` : ''}`,
    `<div class="scroll"><table><thead><tr><th>${tr('Month')}</th><th>${tr('Done')}</th><th>${tr('Target')}</th><th>${tr('Difference')}</th><th>${tr('Per day')}</th><th>${tr('Change')}</th><th>${tr('Active days')}</th><th>${tr('Best day')}</th><th>${tr('Year vs plan')}</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`, 'wide');
}

/** Every timed entry as a dot, plus a staircase of successive records. */
function entrySky(f) {
  const { h, g } = f, rows = L.dayLog(h, state.sessions, g.first, f.day).filter(r => r.at != null && r.amount > 0).sort((a, b) => a.at - b.at);
  if (rows.length < 10 || f.list.length < 7) return '';
  const W = width(true), H = small() ? 260 : 320, left = 52, right = 14, top = 28, bottom = 26, peak = Math.max(...rows.map(r => r.amount)), step = stepOf(h, peak), roof = Math.ceil(peak / step - 1e-9) * step, fmt = axisFmt(h, roof);
  const x = r => { const d = new Date(r.at); return left + (W - left - right) * (r.day - g.first + (d.getHours() * 60 + d.getMinutes()) / 1440) / f.list.length; }, y = v => top + (H - top - bottom) * (1 - v / roof);
  let s = '', path = '', rings = '', best = 0, last = null;
  for (let v = 0; v <= roof + 1e-9; v += step) s += line(left, y(v), W - right, y(v)) + text(left - 8, y(v) + 4, fmt(v), 'end');
  const every = Math.ceil(f.list.length / Math.max(2, Math.floor((W - left) / 110)));
  f.list.forEach((n, i) => { if ((f.list.length - 1 - i) % every === 0) s += text(Math.max(left + 32, Math.min(W - 36, left + (W - left - right) * (i + .5) / f.list.length)), H - 6, date(n)); });
  const points = rows.map(r => {
    const p = { x: Math.min(W - right, x(r)), y: y(r.amount), tip: `${show(h, round(r.amount))}\n${moment(r.at)}` };
    if (r.amount > best) { path += path ? `H${f1(p.x)}V${f1(p.y)}` : `M${f1(p.x)} ${f1(p.y)}`; rings += dot(p.x, p.y, 4.5); p.tip += tr('\na record at that time'); best = r.amount; last = p; }
    return p;
  });
  s += `<path class="stars" d="${points.map(p => `M${f1(p.x)} ${f1(p.y)}h0`).join('')}"/><path class="steps" d="${path}H${W - right}"/><path class="rings" d="${rings}"/>` + text(Math.min(Math.max(last.x, left + 70), W - right - 70), last.y - 12, tr`Record: ${show(h, round(best))}`, 'middle', 'reflabel');
  pickers.set('goalsky', nearest(points));
  return card(tr('Sky of entries'), tr`Every dot is one entry: the higher, the more at once. ${num(rows.length)} ${plural(rows.length, 'entry', 'entries')}, ${dotted(esc(show(h, round(mean(rows.map(r => r.amount))))))} on average`, svg('goalsky', W, H, tr('Entries by date and size'), s) + `<p class="keys">${key('k-dot', tr('entry'))}${key('k-line', tr('record at the time'))}</p>`, 'wide');
}

/** What the year would end with at different daily averages. */
function scenarios(f) {
  const { h, g, day } = f, left = g.end - 1 - day;
  if (!f.live || left < 7 || f.list.length < 15) return '';
  const full = f.months.filter(m => !m.ahead && !m.running), top = full.reduce((a, m) => !a || m.daily > a.daily ? m : a, null);
  const list = [[tr('Like the last 7 days'), pace(f, 7)], ...(f.list.length > 31 ? [[tr('Like the last 30 days'), pace(f, 30)]] : []), [tr('Like the average since the start'), pace(f, 400)], ...(top && full.length > 1 ? [[tr`Like the best month (${MONTHS_LONG[top.m]})`, top.daily]] : [])];
  const ends = list.map(([, v]) => g.total + v * left), peak = Math.max(g.target, ...ends);
  return card(tr('Where the year will end'), tr`If every following day looked like the chosen period. The line is the goal: ${dotted(esc(amount(h, g.target)))}`, `<ul class="links scen">${list.map(([name, v], i) => {
    const when = g.done ? null : v > 0 ? day + Math.ceil((g.target - g.total) / v - 1e-6) : Infinity;
    return `<li><div><small>${tr`${name}, ${esc(show(h, round(v)))} a day</small>${bar(ends[i] / peak, g.target / peak)}<b>${esc(show(h, Math.round(ends[i])))}</b><small>${g.done ? tr`${num(Math.round(ends[i] / g.target * 100))}% of the goal` : when < g.end ? tr`goal ${date(when)}` : tr`${esc(show(h, Math.ceil(g.target - ends[i])))} short`}`}</small></div></li>`;
  }).join('')}</ul>`, 'wide');
}

/** Goal cards: top at the beginning of the statistics, more after the charts shared by all habits. */
export function goalCards(h, t, chosen) {
  const years = goalYears(h, t);
  if (!years.length) return { top: '', more: '' };
  const y = years.includes(chosen) ? chosen : years.at(-1), f = yearFacts(h, y, t), before = years.includes(y - 1) ? yearFacts(h, y - 1, t) : null;
  const pick = years.length < 2 ? '' : `<select data-act-change="goal-year" aria-label="${tr('Goal year')}">${[...years].reverse().map(y => `<option ${y === f.y ? 'selected' : ''}>${y}</option>`).join('')}</select>`;
  return {
    top: `<section class="card wide"><div class="cardhead"><h2>${tr`Goal ${f.y}`}</h2>${pick}</div>${goalBox(h, f.g, true)}${numbers(f)}</section>${road(f, before)}${spare(f)}${monthTape(f)}${monthTable(f)}`,
    more: entrySky(f) + scenarios(f),
  };
}
