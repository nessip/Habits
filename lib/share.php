<?php
declare(strict_types=1);

// Public dashboards: a link that shows the chosen habits without logging in. Read only.
// The link holds 128 random bits, and everything a guest gets comes from public_view().

const MAX_SHARES = 50;

/** The link no longer shows anything; $need tells the page why. */
class ShareError extends AppError
{
    public function __construct(public string $need, public int $status, string $text)
    {
        parent::__construct($text);
    }
}

// ---------- managing (only after logging in) ----------

function shares_list(): array
{
    $habits = [];
    foreach (q('SELECT share_id, habit_id FROM {share_habits} ORDER BY habit_id') as $r) {
        $habits[(int)$r['share_id']][] = (int)$r['habit_id'];
    }
    $out = [];
    foreach (q('SELECT * FROM {shares} ORDER BY id') as $s) {
        $out[] = [
            'id' => (int)$s['id'], 'key' => $s['link_key'], 'name' => $s['name'], 'hours' => (bool)$s['hours'], 'active' => (bool)$s['active'],
            'expires' => $s['expires'] === null ? null : (int)$s['expires'] * 1000, 'expired' => $s['expires'] !== null && (int)$s['expires'] <= time(),
            'views' => (int)$s['views'], 'last_view' => $s['last_view'] === null ? null : (int)$s['last_view'] * 1000,
            'habits' => $habits[(int)$s['id']] ?? [],
        ];
    }
    return $out;
}

function v_share($id): array
{
    $s = q('SELECT * FROM {shares} WHERE id = ?', [v_int($id, 1, PHP_INT_MAX, 'dashboard')])->fetch();
    if (!$s) {
        throw new AppError('This dashboard no longer exists.');
    }
    return $s;
}

function new_share_key(): string
{
    return bin2hex(random_bytes(16));
}

/** Time zone of the owner: it decides when a new day starts on the dashboard. */
function v_zone($v): string
{
    return is_string($v) && in_array($v, timezone_identifiers_list(DateTimeZone::ALL_WITH_BC), true) ? $v : date_default_timezone_get();
}

/** Adds a dashboard (without id) or changes an existing one; the link stays the same. */
function share_save(array $in): void
{
    $name = v_text($in['name'] ?? null, 1, 80, 'name');
    $ids = [];
    foreach (is_array($in['habits'] ?? null) ? $in['habits'] : [] as $id) {
        $ids[] = (int)v_habit($id)['id'];
    }
    $ids = array_unique($ids);
    if (!$ids) {
        throw new AppError('Choose at least one habit.');
    }
    $expires = null;
    if (isset($in['expires'])) {
        $expires = intdiv(v_int($in['expires'], 1, 4102444800000, 'expiry date'), 1000);
        if ($expires <= time()) {
            throw new AppError('The expiry date must be in the future.');
        }
    }
    $fields = [$name, empty($in['hours']) ? 0 : 1, $expires, v_zone($in['tz'] ?? null)];
    $db = db();
    $db->beginTransaction();
    try {
        if (isset($in['id'])) {
            $id = (int)v_share($in['id'])['id'];
            q('UPDATE {shares} SET name = ?, hours = ?, expires = ?, tz = ? WHERE id = ?', [...$fields, $id]);
            q('DELETE FROM {share_habits} WHERE share_id = ?', [$id]);
        } else {
            if ((int)q('SELECT COUNT(*) FROM {shares}')->fetchColumn() >= MAX_SHARES) {
                throw new AppError('You can have {0} dashboards at most.', MAX_SHARES);
            }
            q('INSERT INTO {shares} (name, hours, expires, tz, link_key, active, created) VALUES (?,?,?,?,?,1,?)', [...$fields, new_share_key(), time()]);
            $id = (int)$db->lastInsertId();
        }
        foreach ($ids as $habit) {
            q('INSERT INTO {share_habits} (share_id, habit_id) VALUES (?,?)', [$id, $habit]);
        }
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }
}

/** Turns the link off or on again. */
function share_active(array $in): void
{
    $s = v_share($in['id'] ?? null);
    q('UPDATE {shares} SET active = ?, tz = ? WHERE id = ?', [empty($in['active']) ? 0 : 1, v_zone($in['tz'] ?? $s['tz']), $s['id']]);
}

/** A new link; the old one stops working right away. The counter starts again, because it belongs to the link. */
function share_new_link(array $in): void
{
    q('UPDATE {shares} SET link_key = ?, active = 1, views = 0, last_view = NULL WHERE id = ?', [new_share_key(), v_share($in['id'] ?? null)['id']]);
}

function share_delete(array $in): void
{
    q('DELETE FROM {shares} WHERE id = ?', [v_share($in['id'] ?? null)['id']]);
}

/** For the backup: the settings without the links. */
function export_shares(): array
{
    return array_map(static fn($s) => ['name' => $s['name'], 'hours' => $s['hours'], 'habits' => $s['habits']], shares_list());
}

/**
 * After loading a backup every dashboard is off and has a new link, so that an old backup can't
 * publish something that was taken down in the meantime. $map: habit id in the backup => id in the database.
 */
function import_shares($shares, array $map): void
{
    if (!is_array($shares)) { // an older backup doesn't know the dashboards; their habits were deleted together with the old data
        q('UPDATE {shares} SET active = 0');
        return;
    }
    q('DELETE FROM {shares}');
    foreach (array_slice($shares, 0, MAX_SHARES) as $s) {
        q('INSERT INTO {shares} (name, hours, expires, tz, link_key, active, created) VALUES (?,?,NULL,?,?,0,?)',
          [v_text($s['name'] ?? null, 1, 80, 'name'), empty($s['hours']) ? 0 : 1, v_zone(null), new_share_key(), time()]);
        $id = (int)db()->lastInsertId();
        foreach (array_unique((array)($s['habits'] ?? [])) as $habit) {
            if (is_int($habit) && isset($map[$habit])) {
                q('INSERT INTO {share_habits} (share_id, habit_id) VALUES (?,?)', [$id, $map[$habit]]);
            }
        }
    }
}

// ---------- the guest's view ----------

/** Everything a guest can see. Only reads, apart from the counter of openings. */
function public_view(array $in): array
{
    $key = $in['d'] ?? null;
    $s = is_string($key) && preg_match('/^[0-9a-f]{32}$/D', $key) ? q('SELECT * FROM {shares} WHERE link_key = ?', [$key])->fetch() : false;
    if (!$s) {
        throw new ShareError('gone', 404, 'This link is wrong or has been replaced with a new one.');
    }
    if (!$s['active']) {
        throw new ShareError('off', 410, 'The owner has turned this dashboard off.');
    }
    if ($s['expires'] !== null && (int)$s['expires'] <= time()) {
        throw new ShareError('expired', 410, 'This link has expired.');
    }
    db()->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    db()->exec('START TRANSACTION READ ONLY');
    $ids = array_map('intval', q('SELECT habit_id FROM {share_habits} WHERE share_id = ?', [$s['id']])->fetchAll(PDO::FETCH_COLUMN));
    if (!$ids) {
        throw new ShareError('off', 410, 'There is nothing on this dashboard now.');
    }
    $now = new DateTime('now', new DateTimeZone(v_zone($s['tz'])));
    $prefs = prefs();
    $offset = $now->getOffset();
    if ((int)$now->format('G') < $prefs['day_start']) {
        $now->modify('-1 day');
    }
    $about = ['name' => $s['name'], 'hours' => (bool)$s['hours'], 'today' => $now->format('Y-m-d'), 'offset' => intdiv($offset, 60)];
    // the same mark = nothing has changed since the previous answer, so the data doesn't have to be sent again
    $mark = substr(hash('sha256', json_encode([$about, $ids, $prefs['design'], $prefs['day_start'], setting('rev')])), 0, 16);
    $out = ['share' => $about, 'mark' => $mark];
    if (($in['mark'] ?? null) === $mark) {
        $out['same'] = true;
    } else {
        $out += public_data($ids, (bool)$s['hours'], $prefs);
    }
    db()->exec('COMMIT');
    if (!empty($in['first']) && !is_logged_in()) { // the owner's own visits don't count
        q('UPDATE {shares} SET views = views + 1, last_view = ? WHERE id = ?', [time(), $s['id']]);
    }
    return $out;
}

/** Every field is listed by name, so that nothing added to the app later becomes public by itself. */
function public_data(array $ids, bool $hours, array $prefs): array
{
    $all = snapshot(0, $ids);
    $fields = array_flip(['id', 'name', 'icon', 'color', 'type', 'unit', 'step', 'start_date', 'archived', 'more', 'plans']);
    $habits = array_map(static fn($h) => array_intersect_key($h, $fields), $all['habits']);
    $events = array_filter($all['events'], static fn($e) => $e[3] > 0); // 0 = deleted
    $sessions = array_filter($all['sessions'], static fn($s) => $s[3] > 0);
    if (!$hours) {
        // without hours: bad habits and counts as one total a day; the others have their day totals in entries
        $logged = [];
        foreach ($habits as $h) {
            $logged[$h['id']] = in_array($h['type'], LOGGED, true);
        }
        $days = [];
        foreach ($events as [$id, , $day, $amount]) {
            if ($logged[$id]) {
                $days[$id . $day] ??= [$id, null, $day, 0.0];
                $days[$id . $day][3] = round($days[$id . $day][3] + $amount, 2);
            }
        }
        usort($days, static fn($a, $b) => $a[2] <=> $b[2]);
        $events = $days;
        $sessions = [];
    }
    return [
        'habits'   => $habits,
        'entries'  => $all['entries'],
        'sessions' => array_values($sessions),
        'events'   => array_values($events),
        'runs'     => array_values(array_filter($all['runs'], static fn($r) => !$r[3])), // a long timer is made of times, so it always has them
        'prefs'    => ['day_start' => $hours ? $prefs['day_start'] : 0, 'design' => $prefs['design']],
    ];
}
