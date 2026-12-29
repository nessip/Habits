// Widget nawyków dla aplikacji Scriptable (iOS 17 lub nowszy). Ten plik zawiera Twój klucz: nikomu go nie wysyłaj.
const URL_API = '__URL__', KEY = '__KEY__';
let english = '__LANG__' === 'en'; // potem język z ustawień aplikacji

const files = FileManager.local(), cache = files.joinPath(files.documentsDirectory(), 'habits-widget.json');
const say = (pl, en) => english ? en : pl;
const number = v => english ? (Math.round(v * 100) / 100).toLocaleString('en-US') : String(Math.round(v * 100) / 100).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))(?<!,\d*)/g, ' ');

async function call(body) {
  const r = new Request(URL_API + 'api.php?a=widget');
  r.method = 'POST';
  r.timeoutInterval = 12;
  r.headers = { 'Content-Type': 'application/json', 'X-Habits-Key': KEY };
  r.body = JSON.stringify({ ...body, tz: -new Date().getTimezoneOffset() });
  const data = await r.loadJSON();
  if (data.error) throw Object.assign(new Error(data.error), { fromServer: true });
  files.writeString(cache, JSON.stringify(data));
  return data;
}

const action = args.widgetAction?.id;
let data = null, problem = '';
try {
  data = await call(action?.startsWith('add:') ? { h: Number(action.slice(4)), id: UUID.string() } : {});
} catch (e) {
  problem = e.fromServer ? e.message : say('Brak połączenia', 'No connection');
  // przycisk ze starego widgetu albo brak sieci: pokaż to, co wiadomo
  try { data = await call({}); } catch { if (files.fileExists(cache)) data = JSON.parse(files.readString(cache)); }
}

if (data?.lang) english = data.lang === 'en';

// Parametr widgetu: nazwy nawyków po przecinku. Pusty = kolejne nawyki z ekranu głównego.
const wanted = String(args.widgetParameter || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const all = data?.habits || [];
const chosen = wanted.length ? wanted.map(n => all.find(h => h.name.toLowerCase() === n)).filter(Boolean) : all.filter(h => !h.hidden);

const family = config.widgetFamily || 'medium', small = family === 'small';
const [columns, rows] = small ? [1, 1] : family === 'medium' ? [2, 2] : family === 'large' ? [2, 4] : [4, 4];

function lines(h) {
  const unit = h.unit ? ' ' + h.unit : '';
  if (h.type === 'bad') return [`${say('Dziś', 'Today')} ${number(h.value)}${unit}`];
  if (h.freq === 'yearly') return [`${say('Dziś', 'Today')} ${number(h.value)}${unit}`, `${say('Miesiąc', 'Month')} ${number(h.month)} / ${number(Math.ceil(h.monthNeed))}`];
  const today = h.type === 'check' ? (h.done ? say('Zrobione', 'Done') : say('Do zrobienia', 'To do')) : `${number(h.value)} / ${number(h.target)}${unit}`;
  return h.need ? [`${h.times} ${h.freq === 'weekly' ? say(`z ${h.need} w tygodniu`, `of ${h.need} this week`) : say(`z ${h.need} w miesiącu`, `of ${h.need} this month`)}`, ...(h.type === 'check' ? [] : [`${say('Dziś', 'Today')} ${today}`])] : [today];
}

function text(parent, value, size, bold, color = Color.white()) {
  const t = parent.addText(value);
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;
  return t;
}

function button(parent, h) {
  const b = parent.addStack(), done = h.type === 'check' && h.done;
  b.size = small ? new Size(56, 40) : new Size(44, 34);
  b.cornerRadius = small ? 20 : 17;
  b.centerAlignContent();
  b.backgroundColor = done ? new Color(h.color) : new Color('#ffffff', 0.2);
  text(b, h.type === 'check' ? '✓' : '+' + number(h.step), small ? 17 : 14, true, new Color('#ffffff', h.type === 'check' && !done ? 0.55 : 1));
  if (!done) b.setAction(`${h.name}: ${h.type === 'check' ? say('zrobione', 'done') : say('dodaj ', 'add ') + number(h.step)}`, { id: 'add:' + h.id });
}

const faint = new Color('#ffffff', 0.8);

/** Mały widget: jeden nawyk na całej powierzchni. */
function bigTile(s, h) {
  const top = s.addStack();
  top.centerAlignContent();
  text(top, h.icon, 28, false);
  top.addSpacer();
  button(top, h);
  s.addSpacer();
  text(s, h.name, 16, true);
  for (const line of lines(h)) text(s, line, 13, false, faint);
  if (h.last) { // czas od ostatniego wpisu odświeża się sam
    const d = s.addDate(new Date(h.last));
    d.applyRelativeStyle();
    d.font = Font.systemFont(13);
    d.textColor = faint;
  }
}

/** Średni i duży widget: kilka nawyków obok siebie. */
function tile(parent, h) {
  const s = parent.addStack();
  s.setPadding(8, 10, 8, 8);
  s.cornerRadius = 16;
  s.backgroundColor = new Color(h.color, 0.32);
  s.centerAlignContent();
  const left = s.addStack();
  left.layoutVertically();
  text(left, `${h.icon} ${h.name}`, 13, true);
  left.addSpacer(3);
  text(left, lines(h).at(h.need ? 0 : -1), 11, false, faint);
  s.addSpacer();
  button(s, h);
}

const w = new ListWidget();
w.url = URL_API;
w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
const shown = chosen.slice(0, columns * rows);
w.backgroundColor = new Color('#0f1118');
if (small && shown[0]) {
  const g = new LinearGradient();
  g.colors = [new Color('#0f1118'), new Color(shown[0].color)];
  g.locations = [0, 2.2];
  w.backgroundGradient = g;
}
w.setPadding(small ? 14 : 10, small ? 14 : 10, small ? 14 : 10, small ? 14 : 10);
if (problem) text(w, problem, 11, true, new Color('#ffd60a'));
if (!shown.length) text(w, wanted.length && data ? say('Sprawdź nazwę nawyku w parametrze widgetu', 'Check the habit name in the widget parameter') : data ? say('Brak nawyków', 'No habits') : say('Otwórz Habits i skopiuj skrypt ponownie', 'Open Habits and copy the script again'), 13, false).lineLimit = 4;
if (small && shown[0]) bigTile(w, shown[0]);
for (let r = 0; !small && r * columns < shown.length; r++) {
  if (r) w.addSpacer(8);
  const line = w.addStack();
  line.spacing = 8;
  for (const h of shown.slice(r * columns, (r + 1) * columns)) tile(line, h);
}

if (config.runsInWidget) Script.setWidget(w);
else await w.presentMedium();
Script.complete();
