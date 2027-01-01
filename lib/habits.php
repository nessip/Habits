<?php
declare(strict_types=1);

const TYPES = ['check', 'count', 'time', 'bad', 'run', 'tally']; // bad = bad habit, run = long timer, tally = only counting, without a goal
const LOGGED = ['bad', 'tally']; // stored as events alone, so one can be turned into the other
const DEFAULT_PREFS = ['day_start' => 0, 'sound' => true, 'wake' => true, 'notify' => false, 'lang' => 'pl', 'design' => 'classic']; // the installer sets lang; databases from before the language choice were in Polish

function prefs(): array
{
    return array_merge(DEFAULT_PREFS, json_decode((string)setting('prefs'), true) ?: []);
}

// ---------- validation ----------

function v_day($v): string
{
    $d = is_string($v) ? DateTime::createFromFormat('!Y-m-d', $v) : false;
    if (!$d || $d->format('Y-m-d') !== $v || $v < '2000-01-01' || $v > '2100-01-01') {
        throw new AppError('Invalid date.');
    }
    return $v;
}

function v_num($v, float $min, float $max, string $what): float
{
    if ((!is_int($v) && !is_float($v)) || $v < $min || $v > $max) {
        throw new AppError('Invalid value: {0}.', tr($what));
    }
    return (float)$v;
}

function v_int($v, int $min, int $max, string $what): int
{
    if (!is_int($v)) {
        throw new AppError('Invalid value: {0}.', tr($what));
    }
    return (int)v_num($v, $min, $max, $what);
}

function v_text($v, int $min, int $max, string $what): string
{
    $v = is_string($v) ? trim($v) : '';
    if (!mb_check_encoding($v, 'UTF-8') || mb_strlen($v) < $min || mb_strlen($v) > $max) {
        throw new AppError('Invalid value: {0}.', tr($what));
    }
    return $v;
}

function v_enum($v, array $allowed, string $what): string
{
    if (!in_array($v, $allowed, true)) {
        throw new AppError('Invalid value: {0}.', tr($what));
    }
    return $v;
}

function v_habit($id): array
{
    $h = q('SELECT * FROM {habits} WHERE id = ?', [v_int($id, 1, PHP_INT_MAX, 'habit')])->fetch();
    if (!$h) {
        throw new AppError('This habit no longer exists.');
    }
    return $h;
}

function v_plan(array $p, string $type): array
{
    if ($type === 'run' || in_array($type, LOGGED, true)) { // no goal and no schedule
        return ['target' => 1.0, 'freq' => 'daily', 'days' => 127, 'per_week' => 7];
    }
    $freq = v_enum($p['freq'] ?? null, ['daily', 'days', 'weekly', 'monthly', 'yearly'], 'frequency');
    if ($freq === 'yearly' && $type === 'check') {
        throw new AppError('A yearly goal needs a habit with an amount or time.');
    }
    return [
        'target'   => $type === 'check' ? 1.0 : v_num($p['target'] ?? null, 0.01, 9999999, 'goal'),
        'freq'     => $freq,
        'days'     => $freq === 'days' ? v_int($p['days'] ?? null, 1, 127, 'days of the week') : 127,
        'per_week' => match ($freq) { // how many times per period
            'weekly'  => v_int($p['per_week'] ?? null, 1, 7, 'times a week'),
            'monthly' => v_int($p['per_week'] ?? null, 1, 31, 'times a month'),
            default   => 7,
        },
    ];
}

/** Bad habits are hidden on the home screen by default. */
function v_hidden(array $h, string $type): int
{
    return (int)(bool)($h['hidden'] ?? $type === 'bad');
}

/** Long timer: 1 = the more runs the better; 0 = the fewer the better. */
function v_more(array $h, string $type): int
{
    return (int)($type === 'run' && !empty($h['more']));
}

function v_habit_fields(array $h, string $type): array
{
    $color = $h['color'] ?? '';
    if (!is_string($color) || !preg_match('/^#[0-9a-f]{6}$/i', $color)) {
        throw new AppError('Invalid color.');
    }
    $plain = $type === 'check' || $type === 'run';
    return [
        'name'       => v_text($h['name'] ?? null, 1, 80, 'name'),
        'icon'       => v_text($h['icon'] ?? null, 1, 16, 'icon'),
        'color'      => strtolower($color),
        'unit'       => $plain ? '' : ($type === 'time' ? 'min' : v_text($h['unit'] ?? '', 0, 16, 'unit')),
        'step'       => $plain ? 1.0 : v_num($h['step'] ?? null, 0.01, 9999999, 'step'),
        'start_date' => v_day($h['start_date'] ?? null),
    ];
}

// ---------- operations ----------

function put_plan(int $habit, string $from, array $p, int $active = 1): void
{
    q('INSERT INTO {plans} (habit_id, valid_from, target, freq, days, per_week, active) VALUES (?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE target=VALUES(target), freq=VALUES(freq), days=VALUES(days),
       per_week=VALUES(per_week), active=VALUES(active)',
      [$habit, $from, $p['target'], $p['freq'], $p['days'], $p['per_week'], $active]);
}

function plan_on(int $habit, string $day): array
{
    $p = q('SELECT * FROM {plans} WHERE habit_id = ? AND valid_from <= ? ORDER BY valid_from DESC LIMIT 1', [$habit, $day])->fetch();
    return $p ?: q('SELECT * FROM {plans} WHERE habit_id = ? ORDER BY valid_from LIMIT 1', [$habit])->fetch();
}

function add_value(int $habit, string $day, float $delta, int $rev): void
{
    q('INSERT INTO {entries} (habit_id, day, value, skipped, rev) VALUES (?, ?, GREATEST(0, ?), 0, ?)
       ON DUPLICATE KEY UPDATE value = GREATEST(0, value + ?), skipped = 0, rev = VALUES(rev)',
      [$habit, $day, $delta, $rev, $delta]);
}

function add_session(int $habit, string $day, int $started, int $seconds, int $rev): void
{
    $st = q('INSERT IGNORE INTO {sessions} (habit_id, started, day, seconds, rev) VALUES (?,?,?,?,?)',
            [$habit, $started, $day, $seconds, $rev]);
    if ($st->rowCount() === 1) { // the same session stopped on two devices counts once
        add_value($habit, $day, round($seconds / 60, 3), $rev);
    }
}

/**
 * The log of times for habits with an amount or time is in {events}, the day total in {entries}.
 * When the total drops by $cut (minus, a smaller number typed in), the newest entries lose the same amount.
 */
function trim_log(int $habit, string $day, float $cut, int $rev): void
{
    foreach (q('SELECT at, amount FROM {events} WHERE habit_id = ? AND day = ? AND amount > 0 ORDER BY at DESC', [$habit, $day])->fetchAll() as $e) {
        if ($cut < 0.01) {
            return;
        }
        $part = min((float)$e['amount'], $cut);
        q('UPDATE {events} SET amount = ?, rev = ? WHERE habit_id = ? AND at = ?', [(float)$e['amount'] - $part, $rev, $habit, $e['at']]);
        $cut -= $part;
    }
}

function day_value(int $habit, string $day): float
{
    return (float)q('SELECT value FROM {entries} WHERE habit_id = ? AND day = ?', [$habit, $day])->fetchColumn();
}

/** Inserts or changes a run; the runs of one habit must not overlap. */
function put_run(int $habit, int $start, ?int $end, int $rev, bool $exists = false): void
{
    if ($end !== null && $end <= $start) {
        throw new AppError('The end must be later than the start.');
    }
    $clash = q('SELECT 1 FROM {runs} WHERE habit_id = ? AND deleted = 0 AND (started <> ? OR ? = 0)
                AND started < ? AND (ended IS NULL OR ended > ?) LIMIT 1',
               [$habit, $start, $exists ? 1 : 0, $end ?? PHP_INT_MAX, $start])->fetch();
    if ($clash) {
        throw new AppError('This time overlaps another run.');
    }
    q('INSERT INTO {runs} (habit_id, started, ended, deleted, rev) VALUES (?,?,?,0,?)
       ON DUPLICATE KEY UPDATE ended=VALUES(ended), deleted=0, rev=VALUES(rev)', [$habit, $start, $end, $rev]);
}

function v_ms($v): int
{
    // 5 minutes of tolerance for an inaccurate phone clock
    return v_int($v, 946684800000, (time() + 300) * 1000, 'date and time');
}

/** Timer start and entry time. A day of tolerance, because a phone with a wrong clock must not lose the entry. */
function v_loose_ms($v): int
{
    return v_int($v, 946684800000, (time() + 86400) * 1000, 'date and time');
}

function v_typed($id, string ...$types): int
{
    $h = v_habit($id);
    if (!in_array($h['type'], $types, true)) {
        throw new AppError("This operation doesn't fit this habit.");
    }
    return (int)$h['id'];
}

function apply_op(array $op, int $rev): void
{
    switch ($op['t'] ?? '') {
        case 'entry.add':
            $h = v_habit($op['h'] ?? null);
            $day = v_day($op['day'] ?? null);
            $timed = isset($op['at']) && ($h['type'] === 'count' || $h['type'] === 'time'); // older code on the phone doesn't send the time
            $delta = v_num($op['delta'] ?? null, $timed ? 0.01 : -9999999, 9999999, 'value');
            $before = day_value((int)$h['id'], $day);
            add_value((int)$h['id'], $day, $delta, $rev);
            if ($timed) {
                q('INSERT INTO {events} (habit_id, at, day, amount, rev) VALUES (?,?,?,?,?)
                   ON DUPLICATE KEY UPDATE day=VALUES(day), amount=amount+VALUES(amount), rev=VALUES(rev)',
                  [$h['id'], v_loose_ms($op['at']), $day, $delta, $rev]);
            } else {
                trim_log((int)$h['id'], $day, min($before, -$delta), $rev);
            }
            break;

        case 'entry.set':
            $h = v_habit($op['h'] ?? null);
            $day = v_day($op['day'] ?? null);
            $before = day_value((int)$h['id'], $day);
            q('INSERT INTO {entries} (habit_id, day, value, skipped, rev) VALUES (?,?,?,?,?)
               ON DUPLICATE KEY UPDATE value=VALUES(value), skipped=VALUES(skipped), rev=VALUES(rev)',
              [$h['id'], $day, v_num($op['value'] ?? null, 0, 9999999, 'value'),
               empty($op['skipped']) ? 0 : 1, $rev]);
            trim_log((int)$h['id'], $day, $before - $op['value'], $rev);
            break;

        case 'timer.start':
            $id = v_typed($op['h'] ?? null, 'time');
            $day = v_day($op['day'] ?? null);
            $started = v_loose_ms($op['started'] ?? null);
            $old = q('SELECT * FROM {timer} WHERE id = 1')->fetch();
            if ($old && ((int)$old['habit_id'] !== $id || (int)$old['started'] !== $started)) {
                // a timer started earlier on another device: save it instead of losing it
                $sec = min(86400, max(0, intdiv($started - (int)$old['started'], 1000)));
                if ($sec > 0) {
                    add_session((int)$old['habit_id'], $old['day'], (int)$old['started'], $sec, $rev);
                }
            }
            q('REPLACE INTO {timer} (id, habit_id, day, started) VALUES (1,?,?,?)', [$id, $day, $started]);
            break;

        case 'timer.stop':
            $started = v_int($op['started'] ?? null, 1, PHP_INT_MAX, 'time');
            $sec = v_int($op['seconds'] ?? null, 0, 86400, 'time');
            if ($sec > 0) { // 0 = discard without saving, always allowed
                add_session(v_typed($op['h'] ?? null, 'time'), v_day($op['day'] ?? null), v_loose_ms($started), $sec, $rev);
            }
            q('DELETE FROM {timer} WHERE started = ?', [$started]);
            break;

        case 'session.delete':
            $h = v_habit($op['h'] ?? null);
            $s = q('SELECT * FROM {sessions} WHERE habit_id = ? AND started = ?',
                   [$h['id'], v_int($op['started'] ?? null, 1, PHP_INT_MAX, 'time')])->fetch();
            if ($s && $s['seconds'] > 0) {
                q('UPDATE {sessions} SET seconds = 0, rev = ? WHERE habit_id = ? AND started = ?', [$rev, $h['id'], $s['started']]);
                add_value((int)$h['id'], $s['day'], -round($s['seconds'] / 60, 3), $rev);
            }
            break;

        case 'event.add':
            q('INSERT INTO {events} (habit_id, at, day, amount, rev) VALUES (?,?,?,?,?)
               ON DUPLICATE KEY UPDATE day=VALUES(day), amount=VALUES(amount), rev=VALUES(rev)',
              [v_typed($op['h'] ?? null, ...LOGGED), v_ms($op['at'] ?? null), v_day($op['day'] ?? null),
               v_num($op['amount'] ?? null, 0.01, 9999999, 'amount'), $rev]);
            break;

        case 'event.delete':
            $h = v_habit($op['h'] ?? null);
            $at = v_loose_ms($op['at'] ?? null);
            $e = q('SELECT day, amount FROM {events} WHERE habit_id = ? AND at = ? AND amount > 0', [$h['id'], $at])->fetch();
            if ($e) {
                q('UPDATE {events} SET amount = 0, rev = ? WHERE habit_id = ? AND at = ?', [$rev, $h['id'], $at]);
                if (!in_array($h['type'], LOGGED, true)) { // the day total drops together with the entry
                    add_value((int)$h['id'], $e['day'], -(float)$e['amount'], $rev);
                }
            }
            break;

        case 'run.start':
            put_run(v_typed($op['h'] ?? null, 'run'), v_ms($op['started'] ?? null), null, $rev);
            break;

        case 'run.stop':
            $id = v_typed($op['h'] ?? null, 'run');
            $run = q('SELECT * FROM {runs} WHERE habit_id = ? AND started = ? AND deleted = 0', [$id, v_ms($op['started'] ?? null)])->fetch();
            if (!$run) {
                throw new AppError('This run no longer exists.');
            }
            if ($run['ended'] === null) { // stopped earlier on another device: the first stop stays
                put_run($id, (int)$run['started'], v_ms($op['ended'] ?? null), $rev, true);
            }
            break;

        case 'run.save': // changing the times (old = the current start) or adding a past run
            $id = v_typed($op['h'] ?? null, 'run');
            if (isset($op['old'])) {
                q('UPDATE {runs} SET deleted = 1, rev = ? WHERE habit_id = ? AND started = ?', [$rev, $id, v_ms($op['old'])]);
            }
            put_run($id, v_ms($op['started'] ?? null), isset($op['ended']) ? v_ms($op['ended']) : null, $rev);
            break;

        case 'run.delete':
            q('UPDATE {runs} SET deleted = 1, rev = ? WHERE habit_id = ? AND started = ?',
              [$rev, v_typed($op['h'] ?? null, 'run'), v_ms($op['started'] ?? null)]);
            break;

        case 'habit.save':
            save_habit($op);
            break;

        case 'habit.hide': // only the home screen; the statistics stay the same
            $h = v_habit($op['h'] ?? null);
            q('UPDATE {habits} SET hidden = ? WHERE id = ?', [empty($op['hidden']) ? 0 : 1, $h['id']]);
            break;

        case 'habit.archive':
            $h = v_habit($op['h'] ?? null);
            $day = v_day($op['day'] ?? null);
            put_plan((int)$h['id'], $day, plan_on((int)$h['id'], $day), 0);
            q('UPDATE {habits} SET archived = 1 WHERE id = ?', [$h['id']]);
            q('DELETE FROM {timer} WHERE habit_id = ?', [$h['id']]);
            q('UPDATE {runs} SET ended = GREATEST(started + 1, ?), rev = ? WHERE habit_id = ? AND ended IS NULL AND deleted = 0',
              [(int)(microtime(true) * 1000), $rev, $h['id']]);
            break;

        case 'habit.restore':
            $h = v_habit($op['h'] ?? null);
            $day = v_day($op['day'] ?? null);
            $plan = plan_on((int)$h['id'], $day);
            q('DELETE FROM {plans} WHERE habit_id = ? AND valid_from >= ? AND active = 0', [$h['id'], $day]);
            put_plan((int)$h['id'], $day, $plan, 1);
            if ($plan['freq'] === 'yearly') {
                close_year((int)$h['id'], (int)substr($day, 0, 4), $plan);
            }
            q('UPDATE {habits} SET archived = 0 WHERE id = ?', [$h['id']]);
            break;

        case 'habit.delete':
            $h = v_habit($op['h'] ?? null);
            q('DELETE FROM {habits} WHERE id = ?', [$h['id']]);
            break;

        case 'habit.order':
            foreach (array_values((array)($op['ids'] ?? [])) as $i => $id) {
                q('UPDATE {habits} SET position = ? WHERE id = ?', [$i, v_int($id, 1, PHP_INT_MAX, 'habit')]);
            }
            break;

        case 'visit':
            q('INSERT INTO {visits} (day, count, rev) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE count = count + 1, rev = VALUES(rev)', [v_day($op['day'] ?? null), $rev]);
            if (isset($op['hour'])) { // older code on the phone doesn't send the hour
                q('INSERT INTO {visit_hours} (day, hour, count, rev) VALUES (?, ?, 1, ?) ON DUPLICATE KEY UPDATE count = count + 1, rev = VALUES(rev)',
                  [v_day($op['day'] ?? null), v_int($op['hour'], 0, 23, 'hour'), $rev]);
            }
            break;

        case 'prefs':
            $p = (array)($op['prefs'] ?? []);
            set_setting('prefs', json_encode([
                'day_start' => v_int($p['day_start'] ?? null, 0, 6, 'start of the day'),
                'sound'     => !empty($p['sound']),
                'wake'      => !empty($p['wake']),
                'notify'    => !empty($p['notify']),
                'lang'      => v_enum($p['lang'] ?? prefs()['lang'], ['pl', 'en'], 'language'), // older code on the phone doesn't send the language
                'design'    => v_enum($p['design'] ?? prefs()['design'], ['classic', 'technical'], 'look'),
            ]));
            break;

        default:
            throw new AppError('Unknown operation.');
    }
}

function save_habit(array $op): void
{
    $in = (array)($op['habit'] ?? []);
    $today = v_day($op['day'] ?? null);
    $old = isset($in['id']) ? v_habit($in['id']) : null;
    $type = $old ? $old['type'] : v_enum($in['type'] ?? null, TYPES, 'type');
    if ($old && in_array($type, LOGGED, true) && in_array($in['type'] ?? null, LOGGED, true)) {
        $type = $in['type']; // the entries stay as they are
    }
    $f = v_habit_fields($in, $type);
    $plan = v_plan((array)($in['plan'] ?? []), $type);
    $year = $plan['freq'] === 'yearly' ? v_int($op['year'] ?? null, 2000, 2099, 'year') : 0;

    if (!$old) {
        $pos = (int)q('SELECT COALESCE(MAX(position), -1) + 1 FROM {habits}')->fetchColumn();
        q('INSERT INTO {habits} (name, icon, color, unit, step, start_date, type, position) VALUES (?,?,?,?,?,?,?,?)',
          [...array_values($f), $type, $pos]);
        $id = (int)db()->lastInsertId();
        q('UPDATE {habits} SET hidden = ?, more_better = ? WHERE id = ?', [v_hidden($in, $type), v_more($in, $type), $id]);
        if ($plan['freq'] === 'yearly') {
            start_year_goal($id, $f['start_date'], $year, $plan);
        } else {
            put_plan($id, $f['start_date'], $plan);
        }
        return;
    }
    if ($old['archived']) {
        throw new AppError('Restore the habit from the archive first.');
    }
    $id = (int)$old['id'];
    q('UPDATE {habits} SET name=?, icon=?, color=?, unit=?, step=?, start_date=?, type=?, hidden=?, more_better=? WHERE id=?',
      [...array_values($f), $type, isset($in['hidden']) ? v_hidden($in, $type) : $old['hidden'], isset($in['more']) ? v_more($in, $type) : $old['more_better'], $id]);
    $current = plan_on($id, $today);
    if (($plan['freq'] === 'yearly') !== ($current['freq'] === 'yearly')) {
        throw new AppError("A yearly goal can't be turned into a regular habit or the other way round. Add a new habit.");
    }
    if ($year) {
        if ($old['start_date'] > $today) { // it hasn't started yet: set everything anew
            q('DELETE FROM {plans} WHERE habit_id = ?', [$id]);
            start_year_goal($id, $f['start_date'], $year, $plan);
            return;
        }
        q('DELETE FROM {plans} WHERE habit_id = ? AND valid_from BETWEEN ? AND ?', [$id, "$year-01-01", "$year-12-31"]);
        put_plan($id, max($f['start_date'], "$year-01-01"), $plan);
        close_year($id, $year, $plan);
        return;
    }
    if (($op['scope'] ?? 'today') === 'all') {
        q('UPDATE {plans} SET target=?, freq=?, days=?, per_week=? WHERE habit_id=?', [...array_values($plan), $id]);
        return;
    }
    foreach ($plan as $k => $v) {
        if ((string)(is_float($v) ? (float)$current[$k] : $current[$k]) !== (string)$v) {
            put_plan($id, $today, $plan);
            return;
        }
    }
}

function start_year_goal(int $id, string $start, int $year, array $plan): void
{
    $start = max($start, "$year-01-01");
    if ($start > "$year-12-31") {
        throw new AppError('The start date must be in the year of the goal.');
    }
    q('UPDATE {habits} SET start_date = ? WHERE id = ?', [$start, $id]);
    put_plan($id, $start, $plan);
    close_year($id, $year, $plan);
}

/** Ends the goal on the last day of its year, unless the next year already has its own goal. */
function close_year(int $id, int $year, array $plan): void
{
    $next = ($year + 1) . '-01-01';
    if (!q('SELECT 1 FROM {plans} WHERE habit_id = ? AND valid_from = ? AND active = 1', [$id, $next])->fetch()) {
        put_plan($id, $next, $plan, 0);
    }
}

// ---------- synchronization ----------

function sync(array $ops, int $since): array
{
    if (count($ops) > 1000) {
        throw new AppError('Too many changes at once.');
    }
    $db = db();
    $db->beginTransaction();
    // the lock on the "rev" row makes simultaneous devices wait in line
    $rev = (int)q("SELECT v FROM {settings} WHERE k = 'rev' FOR UPDATE")->fetchColumn();
    $rejected = [];
    if ($ops) {
        $rev++;
        foreach ($ops as $op) {
            $id = is_array($op) && is_string($op['id'] ?? null) ? $op['id'] : '';
            if (!preg_match('/^[0-9a-z-]{8,36}$/', $id)) {
                throw new AppError('Invalid data.');
            }
            if (q('INSERT IGNORE INTO {ops} (id, at) VALUES (?, ?)', [$id, time()])->rowCount() === 0) {
                continue; // already done
            }
            $db->exec('SAVEPOINT op');
            try {
                apply_op($op, $rev);
            } catch (AppError $e) {
                $db->exec('ROLLBACK TO SAVEPOINT op');
                $rejected[$id] = $e->getMessage();
            }
        }
        set_setting('rev', (string)$rev);
        // the ids stay forever: a change sent again even after a year offline won't count twice
    }
    $full = $since <= 0 || $since > $rev || $since < (int)setting('reset_rev');
    $out = snapshot($full ? 0 : $since) + ['full' => $full, 'rev' => $rev, 'rejected' => (object)$rejected];
    $db->commit();
    return $out;
}

/** $only = ids of the habits to read, for a public dashboard; null = everything. */
function snapshot(int $since, ?array $only = null): array
{
    $these = static fn(string $column) => $only === null ? '' : " AND $column IN (" . implode(',', array_map('intval', $only) ?: [0]) . ')';
    $habits = [];
    foreach (q('SELECT * FROM {habits} WHERE 1' . $these('id') . ' ORDER BY position, id') as $h) {
        $habits[(int)$h['id']] = [
            'id' => (int)$h['id'], 'name' => $h['name'], 'icon' => $h['icon'], 'color' => $h['color'],
            'type' => $h['type'], 'unit' => $h['unit'], 'step' => (float)$h['step'],
            'start_date' => $h['start_date'], 'archived' => (bool)$h['archived'], 'hidden' => (bool)$h['hidden'], 'more' => (bool)$h['more_better'],
            'plans' => [],
        ];
    }
    foreach (q('SELECT * FROM {plans} WHERE 1' . $these('habit_id') . ' ORDER BY habit_id, valid_from') as $p) {
        $habits[(int)$p['habit_id']]['plans'][] = [
            'from' => $p['valid_from'], 'target' => (float)$p['target'], 'freq' => $p['freq'],
            'days' => (int)$p['days'], 'per_week' => (int)$p['per_week'], 'active' => (bool)$p['active'],
        ];
    }
    $entries = [];
    foreach (q('SELECT * FROM {entries} WHERE rev > ?' . $these('habit_id') . ' ORDER BY day', [$since]) as $e) {
        $entries[] = [(int)$e['habit_id'], $e['day'], (float)$e['value'], (int)$e['skipped']];
    }
    $sessions = [];
    foreach (q('SELECT * FROM {sessions} WHERE rev > ?' . $these('habit_id') . ' ORDER BY started', [$since]) as $s) {
        $sessions[] = [(int)$s['habit_id'], (int)$s['started'], $s['day'], (int)$s['seconds']];
    }
    $events = [];
    foreach (q('SELECT * FROM {events} WHERE rev > ?' . $these('habit_id') . ' ORDER BY at', [$since]) as $e) {
        $events[] = [(int)$e['habit_id'], (int)$e['at'], $e['day'], (float)$e['amount']];
    }
    $runs = [];
    foreach (q('SELECT * FROM {runs} WHERE rev > ?' . $these('habit_id') . ' ORDER BY started', [$since]) as $r) {
        $runs[] = [(int)$r['habit_id'], (int)$r['started'], $r['ended'] === null ? null : (int)$r['ended'], (int)$r['deleted']];
    }
    $visits = [];
    foreach (q('SELECT * FROM {visits} WHERE rev > ? ORDER BY day', [$since]) as $v) {
        $visits[] = [$v['day'], (int)$v['count']];
    }
    $visit_hours = [];
    foreach (q('SELECT * FROM {visit_hours} WHERE rev > ? ORDER BY day, hour', [$since]) as $v) {
        $visit_hours[] = [$v['day'], (int)$v['hour'], (int)$v['count']];
    }
    $t = q('SELECT * FROM {timer} WHERE id = 1')->fetch();
    return [
        'habits'   => array_values($habits),
        'entries'  => $entries,
        'sessions' => $sessions,
        'events'   => $events,
        'runs'     => $runs,
        'visits'   => $visits,
        'visit_hours' => $visit_hours,
        'timer'    => $t ? ['h' => (int)$t['habit_id'], 'day' => $t['day'], 'started' => (int)$t['started']] : null,
        'prefs'    => prefs(),
    ];
}

// ---------- backup ----------

function export_json(): array
{
    return ['app' => 'habits', 'version' => 2, 'exported' => date('c')] + snapshot(0) + ['shares' => export_shares()];
}

function import_json(array $data): void
{
    if (($data['app'] ?? '') !== 'habits' || !in_array($data['version'] ?? 0, [1, 2], true) || !is_array($data['habits'] ?? null)) {
        throw new AppError('This is not a backup file of this app.');
    }
    $db = db();
    $db->beginTransaction();
    try {
        $rev = (int)q("SELECT v FROM {settings} WHERE k = 'rev' FOR UPDATE")->fetchColumn() + 1;
        q('DELETE FROM {habits}');
        $map = [];
        foreach ($data['habits'] as $i => $h) {
            $type = v_enum($h['type'] ?? null, TYPES, 'type');
            $f = v_habit_fields($h, $type);
            if (empty($h['plans']) || !is_array($h['plans'])) {
                throw new AppError('The backup is damaged: a habit has no plan.');
            }
            q('INSERT INTO {habits} (name, icon, color, unit, step, start_date, type, position, archived, hidden, more_better) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
              [...array_values($f), $type, $i, empty($h['archived']) ? 0 : 1, v_hidden($h, $type), v_more($h, $type)]);
            $id = (int)$db->lastInsertId();
            $map[(int)$h['id']] = $id;
            foreach ($h['plans'] as $p) {
                put_plan($id, v_day($p['from'] ?? null), v_plan($p, $type), empty($p['active']) ? 0 : 1);
            }
        }
        foreach ((array)($data['entries'] ?? []) as $e) {
            if (isset($map[$e[0] ?? 0])) {
                q('INSERT INTO {entries} (habit_id, day, value, skipped, rev) VALUES (?,?,?,?,?)',
                  [$map[$e[0]], v_day($e[1] ?? null), v_num($e[2] ?? null, 0, 9999999, 'value'), empty($e[3]) ? 0 : 1, $rev]);
            }
        }
        foreach ((array)($data['sessions'] ?? []) as $s) {
            if (isset($map[$s[0] ?? 0])) {
                q('INSERT INTO {sessions} (habit_id, started, day, seconds, rev) VALUES (?,?,?,?,?)',
                  [$map[$s[0]], v_int($s[1] ?? null, 1, PHP_INT_MAX, 'time'), v_day($s[2] ?? null), v_int($s[3] ?? null, 0, 86400, 'time'), $rev]);
            }
        }
        foreach ((array)($data['events'] ?? []) as $e) {
            if (isset($map[$e[0] ?? 0])) {
                q('INSERT INTO {events} (habit_id, at, day, amount, rev) VALUES (?,?,?,?,?)',
                  [$map[$e[0]], v_loose_ms($e[1] ?? null), v_day($e[2] ?? null), v_num($e[3] ?? null, 0, 9999999, 'amount'), $rev]);
            }
        }
        foreach ((array)($data['runs'] ?? []) as $r) {
            if (isset($map[$r[0] ?? 0]) && empty($r[3])) {
                put_run($map[$r[0]], v_ms($r[1] ?? null), isset($r[2]) ? v_ms($r[2]) : null, $rev);
            }
        }
        if (is_array($data['visits'] ?? null)) { // an older backup doesn't know the visit counter, so the current one stays
            q('DELETE FROM {visits}');
            foreach ($data['visits'] as $v) {
                q('INSERT INTO {visits} (day, count, rev) VALUES (?,?,?)', [v_day($v[0] ?? null), v_int($v[1] ?? null, 0, 999999, 'visits'), $rev]);
            }
        }
        if (is_array($data['visit_hours'] ?? null)) {
            q('DELETE FROM {visit_hours}');
            foreach ($data['visit_hours'] as $v) {
                q('INSERT INTO {visit_hours} (day, hour, count, rev) VALUES (?,?,?,?)',
                  [v_day($v[0] ?? null), v_int($v[1] ?? null, 0, 23, 'hour'), v_int($v[2] ?? null, 0, 999999, 'visits'), $rev]);
            }
        }
        import_shares($data['shares'] ?? null, $map);
        // A running timer comes back only from a fresh backup. From an old one it would count from the day the backup was made.
        $t = $data['timer'] ?? null;
        if (is_array($t) && is_int($t['started'] ?? null) && $t['started'] > (time() - 86400) * 1000 && isset($map[$t['h'] ?? 0])) {
            apply_op(['t' => 'timer.start', 'h' => $map[$t['h']], 'day' => $t['day'] ?? null, 'started' => $t['started']], $rev);
        }
        if (is_array($data['prefs'] ?? null)) {
            apply_op(['t' => 'prefs', 'prefs' => $data['prefs']], $rev);
        }
        set_setting('rev', (string)$rev);
        set_setting('reset_rev', (string)$rev);
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e instanceof PDOException ? new AppError('The backup is damaged, nothing was changed.') : $e;
    }
}

/** Returns a function that writes CSV rows in the format Excel expects in the current language. */
function csv_writer(): callable
{
    $out = fopen('php://output', 'w');
    fwrite($out, "\xEF\xBB\xBF"); // lets Excel recognize accented letters
    // English Excel expects commas between fields and dots in numbers, Polish Excel semicolons and commas
    return static fn(array $r) => fputcsv($out, $r, lang() === 'en' ? ',' : ';', '"', '');
}

/** Apostrophe: a spreadsheet won't treat the text as a formula. */
function csv_text(string $s): string
{
    return preg_match('/^[=+\-@\t\r]/', $s) ? "'" . $s : $s;
}

function csv_num($n): string
{
    $n = (string)round((float)$n, 2);
    return lang() === 'en' ? $n : str_replace('.', ',', $n);
}

/** Bad habits, counts, entries of habits with an amount and runs of long timers, with times in the time zone of the browser. */
function export_events_csv(string $tz): void
{
    $zone = new DateTimeZone(in_array($tz, timezone_identifiers_list(), true) ? $tz : 'UTC');
    $time = static fn($ms) => $ms === null ? '' : (new DateTime('@' . intdiv((int)$ms, 1000)))->setTimezone($zone)->format('Y/m/d H:i');
    $row = csv_writer();
    $row(array_map('tr', ['habit', 'start', 'end', 'hours', 'amount', 'unit']));
    foreach (q('SELECT e.*, h.name, h.unit FROM {events} e JOIN {habits} h ON h.id = e.habit_id WHERE e.amount > 0 ORDER BY h.position, e.at') as $e) {
        $row([csv_text($e['name']), $time($e['at']), '', '', csv_num($e['amount']), csv_text($e['unit'])]);
    }
    foreach (q('SELECT r.*, h.name FROM {runs} r JOIN {habits} h ON h.id = r.habit_id WHERE r.deleted = 0 ORDER BY h.position, r.started') as $r) {
        $row([csv_text($r['name']), $time($r['started']), $time($r['ended']), $r['ended'] === null ? '' : csv_num(($r['ended'] - $r['started']) / 3600000), '', '']);
    }
}

function export_csv(): void
{
    $row = csv_writer();
    $row(array_map('tr', ['date', 'habit', 'value', 'unit', 'goal', 'done', 'skipped']));
    $plans = [];
    foreach (q('SELECT * FROM {plans} ORDER BY valid_from') as $p) {
        $plans[$p['habit_id']][] = $p;
    }
    foreach (q('SELECT e.*, h.name, h.unit FROM {entries} e JOIN {habits} h ON h.id = e.habit_id ORDER BY e.day, h.position') as $e) {
        $plan = $plans[$e['habit_id']][0];
        foreach ($plans[$e['habit_id']] as $p) {
            if ($p['valid_from'] <= $e['day']) {
                $plan = $p;
            }
        }
        $yearly = $plan['freq'] === 'yearly';
        $row([str_replace('-', '/', $e['day']), csv_text($e['name']), csv_num($e['value']), csv_text($e['unit']), csv_num($plan['target']) . ($yearly ? tr(' (year)') : ''),
              $yearly ? '' : ($e['value'] + 0.01 >= $plan['target'] ? tr('yes') : tr('no')), $e['skipped'] ? tr('yes') : tr('no')]);
    }
}
