<?php
declare(strict_types=1);

// iPhone widget (the script js/widget.js in the Scriptable app). It has its own key, which can only show today's state and add entries.

/** State of the widget; with a habit number in the "h" field it adds an entry first. */
function widget(array $in): array
{
    // the day according to the phone's clock, taking the configured start of the day into account
    $prefs = prefs();
    $local = time() + v_int($in['tz'] ?? null, -840, 840, 'time zone') * 60;
    $day = gmdate('Y-m-d', $local - ((int)gmdate('G', $local) < $prefs['day_start'] ? 86400 : 0));
    $message = isset($in['h']) ? widget_add(v_habit($in['h']), $day, $in['id'] ?? null) : null;

    $list = [];
    foreach (q("SELECT * FROM {habits} WHERE archived = 0 AND type <> 'run' ORDER BY position, id") as $h) {
        $tile = widget_tile($h, $day);
        if ($tile) {
            $list[] = $tile;
        }
    }
    return ['habits' => $list, 'message' => $message, 'lang' => lang()];
}

function widget_add(array $h, string $day, $opId): string
{
    $id = (int)$h['id'];
    if ($h['archived'] || $h['type'] === 'run' || (!in_array($h['type'], LOGGED, true) && !widget_plan($h, $day))) {
        throw new AppError("This habit can't be added from the widget now.");
    }
    $at = (int)(microtime(true) * 1000);
    $step = (float)$h['step'];
    $op = match ($h['type']) {
        'check' => ['t' => 'entry.set', 'value' => 1],
        'bad', 'tally' => ['t' => 'event.add', 'at' => $at, 'amount' => $step],
        default => ['t' => 'entry.add', 'at' => $at, 'delta' => $step],
    };
    // the same id in a repeated request won't add the entry twice
    $opId = is_string($opId) ? strtolower($opId) : bin2hex(random_bytes(16));
    $r = sync([$op + ['id' => $opId, 'h' => $id, 'day' => $day]], (int)setting('rev'));
    foreach ((array)$r['rejected'] as $error) {
        throw new AppError($error);
    }
    return $h['type'] === 'check' ? tr('{0}: done', $h['name']) : $h['name'] . ': +' . csv_num($step);
}

/** The plan in force on a given day, or null if the habit isn't active then. */
function widget_plan(array $h, string $day): ?array
{
    $p = $day >= $h['start_date'] ? plan_on((int)$h['id'], $day) : null;
    return $p && $p['active'] ? $p : null;
}

function widget_events(int $habit, string $day): float
{
    return (float)q('SELECT COALESCE(SUM(amount), 0) FROM {events} WHERE habit_id = ? AND day = ?', [$habit, $day])->fetchColumn();
}

function widget_tile(array $h, string $day): ?array
{
    $id = (int)$h['id'];
    $tile = ['id' => $id, 'name' => $h['name'], 'icon' => $h['icon'], 'color' => $h['color'], 'type' => $h['type'],
             'unit' => $h['unit'], 'step' => (float)$h['step'], 'hidden' => (bool)$h['hidden']];
    if ($h['type'] === 'tally') { // the script on the phone shows a bad habit without "last" as today's amount alone
        return ['type' => 'bad', 'value' => widget_events($id, $day), 'last' => null] + $tile;
    }
    if ($h['type'] === 'bad') {
        $last = q('SELECT MAX(at) FROM {events} WHERE habit_id = ? AND amount > 0', [$id])->fetchColumn();
        return $tile + ['value' => widget_events($id, $day), 'last' => $last ? (int)$last : null];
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

/** Same as isDone() in js/logic.js. */
function widget_done(array $h, string $day): bool
{
    $plan = widget_plan($h, $day);
    $e = q('SELECT value, skipped FROM {entries} WHERE habit_id = ? AND day = ?', [$h['id'], $day])->fetch();
    return $plan && $e && !$e['skipped'] && $e['value'] + 0.01 >= $plan['target'];
}

/** Total and requirement of the current month for a yearly goal, same as goalInfo() in js/logic.js. */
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
