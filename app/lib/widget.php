<?php
declare(strict_types=1);

// Widget na iPhonie (skrypt js/widget.js w aplikacji Scriptable). Ma własny klucz, który tylko pokazuje dzisiejszy stan i dodaje wpisy.

/** Stan widgetu; z numerem nawyku w polu "h" najpierw dodaje wpis. */
function widget(array $in): array
{
    // dzień według zegara telefonu, z uwzględnieniem ustawionego początku dnia
    $prefs = array_merge(DEFAULT_PREFS, json_decode((string)setting('prefs'), true) ?: []);
    $local = time() + v_int($in['tz'] ?? null, -840, 840, 'strefa czasowa') * 60;
    $day = gmdate('Y-m-d', $local - ((int)gmdate('G', $local) < $prefs['day_start'] ? 86400 : 0));
    $message = isset($in['h']) ? widget_add(v_habit($in['h']), $day, $in['id'] ?? null) : null;

    $list = [];
    foreach (q("SELECT * FROM {habits} WHERE archived = 0 AND type <> 'run' ORDER BY position, id") as $h) {
        $tile = widget_tile($h, $day);
        if ($tile) {
            $list[] = $tile;
        }
    }
    return ['habits' => $list, 'message' => $message];
}

function widget_add(array $h, string $day, $opId): string
{
    $id = (int)$h['id'];
    if ($h['archived'] || $h['type'] === 'run' || ($h['type'] !== 'bad' && !widget_plan($h, $day))) {
        throw new AppError('Tego nawyku nie można teraz dodać z widgetu.');
    }
    $at = (int)(microtime(true) * 1000);
    $step = (float)$h['step'];
    $op = match ($h['type']) {
        'check' => ['t' => 'entry.set', 'value' => 1],
        'bad'   => ['t' => 'event.add', 'at' => $at, 'amount' => $step],
        default => ['t' => 'entry.add', 'at' => $at, 'delta' => $step],
    };
    // ten sam identyfikator przy powtórzonym żądaniu nie doda wpisu drugi raz
    $opId = is_string($opId) ? strtolower($opId) : bin2hex(random_bytes(16));
    $r = sync([$op + ['id' => $opId, 'h' => $id, 'day' => $day]], (int)setting('rev'));
    foreach ((array)$r['rejected'] as $error) {
        throw new AppError($error);
    }
    return $h['type'] === 'check' ? $h['name'] . ': zrobione' : $h['name'] . ': +' . csv_num($step);
}

/** Plan obowiązujący danego dnia albo null, gdy nawyk wtedy nie działa. */
function widget_plan(array $h, string $day): ?array
{
    $p = $day >= $h['start_date'] ? plan_on((int)$h['id'], $day) : null;
    return $p && $p['active'] ? $p : null;
}

function widget_tile(array $h, string $day): ?array
{
    $id = (int)$h['id'];
    $tile = ['id' => $id, 'name' => $h['name'], 'icon' => $h['icon'], 'color' => $h['color'], 'type' => $h['type'],
             'unit' => $h['unit'], 'step' => (float)$h['step'], 'hidden' => (bool)$h['hidden']];
    if ($h['type'] === 'bad') {
        $today = (float)q('SELECT COALESCE(SUM(amount), 0) FROM {events} WHERE habit_id = ? AND day = ?', [$id, $day])->fetchColumn();
        $last = q('SELECT MAX(at) FROM {events} WHERE habit_id = ? AND amount > 0', [$id])->fetchColumn();
        return $tile + ['value' => $today, 'last' => $last ? (int)$last : null];
    }
    $plan = widget_plan($h, $day);
    if (!$plan) {
        return null;
    }
    $value = day_value($id, $day);
    $tile += ['value' => $value, 'freq' => $plan['freq']];
    if ($plan['freq'] === 'yearly') {
        return $tile + widget_goal($h, $day, (float)$plan['target']);
    }
    $tile += ['target' => (float)$plan['target'], 'done' => widget_done($h, $day)];
    if ($plan['freq'] === 'weekly' || $plan['freq'] === 'monthly') {
        $week = $plan['freq'] === 'weekly';
        $from = $week ? date('Y-m-d', strtotime('monday this week', strtotime($day))) : substr($day, 0, 8) . '01';
        $to = $week ? date('Y-m-d', strtotime("$from +6 days")) : date('Y-m-t', strtotime($day));
        $times = 0;
        foreach (q('SELECT day FROM {entries} WHERE habit_id = ? AND value > 0 AND day BETWEEN ? AND ?', [$id, $from, $to])->fetchAll() as $e) {
            $times += (int)widget_done($h, $e['day']);
        }
        $tile += ['times' => $times, 'need' => $week ? (int)$plan['per_week'] : min((int)$plan['per_week'], (int)substr($to, 8))];
    }
    return $tile;
}

/** Jak isDone() w js/logic.js. */
function widget_done(array $h, string $day): bool
{
    $plan = widget_plan($h, $day);
    $e = q('SELECT value, skipped FROM {entries} WHERE habit_id = ? AND day = ?', [$h['id'], $day])->fetch();
    return $plan && $e && !$e['skipped'] && $e['value'] + 0.01 >= $plan['target'];
}

/** Suma i wymóg bieżącego miesiąca dla celu rocznego, jak goalInfo() w js/logic.js. */
function widget_goal(array $h, string $day, float $target): array
{
    $sum = static fn($a, $b) => (float)q('SELECT COALESCE(SUM(value), 0) FROM {entries} WHERE habit_id = ? AND day >= ? AND day < ?', [$h['id'], $a, $b])->fetchColumn();
    $first = max($h['start_date'], substr($day, 0, 4) . '-01-01');
    $month = substr($day, 0, 8) . '01';
    $from = max($first, $month);
    $tomorrow = date('Y-m-d', strtotime("$day +1 day"));
    $days = (int)date('t', strtotime($day));
    $weight = ($days - (int)substr($from, 8) + 1) / $days;
    $need = max(0, $target - $sum($first, $month)) * $weight / ($weight + 12 - (int)substr($day, 5, 2));
    return ['month' => $sum($from, $tomorrow), 'monthNeed' => $need];
}
