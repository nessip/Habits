<?php
declare(strict_types=1);

ini_set('display_errors', '0');
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/auth.php';
require __DIR__ . '/lib/habits.php';
require __DIR__ . '/lib/widget.php';
require __DIR__ . '/lib/share.php';

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(array $data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    exit;
}

try {
    // the app sends its language in a header; downloads and the widget take it from the settings
    lang($_SERVER['HTTP_X_HABITS_LANG'] ?? browser_lang());
    if (!config()) {
        respond(['error' => tr('The app is not installed yet.'), 'need' => 'install'], 503);
    }
    $action = (string)($_GET['a'] ?? '');

    if ($_SERVER['REQUEST_METHOD'] === 'GET') { // file downloads
        if (!is_logged_in()) {
            respond(['error' => tr('Log in.'), 'need' => 'login'], 401);
        }
        migrate();
        lang(prefs()['lang']);
        // all tables from a single moment, even if another device is saving something right now
        db()->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        db()->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT');
        $name = 'habits-' . date('Y-m-d');
        if ($action === 'export') {
            header("Content-Disposition: attachment; filename=\"$name.json\"");
            respond(export_json());
        }
        if ($action === 'csv' || $action === 'csv_events') {
            $file = $action === 'csv' ? $name : $name . '-events';
            header("Content-Disposition: attachment; filename=\"$file.csv\"");
            header('Content-Type: text/csv; charset=utf-8');
            $action === 'csv' ? export_csv() : export_events_csv((string)($_GET['tz'] ?? ''));
            exit;
        }
        respond(['error' => tr('Unknown address.')], 404);
    }

    if ($action === 'widget') { // widget on the phone: its own key instead of a cookie
        lang(prefs()['lang']);
        if (!widget_key_ok((string)($_SERVER['HTTP_X_HABITS_KEY'] ?? ''))) {
            respond(['error' => tr('The widget key is no longer valid. Create a new script in Habits Settings.')], 401);
        }
        migrate();
        $in = json_decode((string)file_get_contents('php://input', false, null, 0, 4096), true);
        respond(widget(is_array($in) ? $in : []));
    }

    // a custom header blocks requests forged by other websites (CSRF)
    if (($_SERVER['HTTP_X_HABITS'] ?? '') !== '1') {
        respond(['error' => tr('Request not allowed.')], 403);
    }
    if ($action === 'public') { // a public dashboard: the key from the link instead of a login, and only reading
        migrate();
        $in = json_decode((string)file_get_contents('php://input', false, null, 0, 4096), true);
        respond(public_view(is_array($in) ? $in : []));
    }
    if ($action !== 'login' && !is_logged_in()) {
        respond(['error' => tr('Log in.'), 'need' => 'login'], 401);
    }
    $limit = ['login' => 4096, 'import' => 8 << 20][$action] ?? 1 << 20;
    $body = (string)file_get_contents('php://input', false, null, 0, $limit + 1);
    if (strlen($body) > $limit) {
        respond(['error' => tr('Too much data in one request.')], 413);
    }
    $in = json_decode($body, true);
    if (!is_array($in)) {
        throw new AppError('Invalid data.');
    }

    if ($action === 'login') {
        login(is_string($in['password'] ?? null) ? $in['password'] : '');
        respond(['ok' => true]);
    }
    migrate();
    switch ($action) {
        case 'sync':
            respond(sync(array_values((array)($in['ops'] ?? [])), (int)($in['since'] ?? 0)));
            // no break: respond() ends the script
        case 'logout':
            logout();
            break;
        case 'logout_others':
            logout_others();
            break;
        case 'password':
            change_password((string)($in['old'] ?? ''), (string)($in['new'] ?? ''));
            break;
        case 'widget_state':
            respond(['active' => setting('widget_key') !== null]);
            // no break: respond() ends the script
        case 'widget_new':
            respond(['key' => widget_key_new()]);
            // no break
        case 'widget_off':
            widget_key_off();
            break;
        case 'shares':
            respond(['shares' => shares_list()]);
            // no break: respond() ends the script
        case 'share_save':
        case 'share_active':
        case 'share_new_link':
        case 'share_delete':
            $action($in);
            respond(['shares' => shares_list()]);
            // no break
        case 'import':
            import_json($in);
            break;
        default:
            respond(['error' => tr('Unknown address.')], 404);
    }
    respond(['ok' => true]);
} catch (ShareError $e) {
    respond(['error' => $e->getMessage(), 'need' => $e->need], $e->status);
} catch (AppError $e) {
    respond(['error' => $e->getMessage()], 400);
} catch (Throwable $e) {
    error_log('habits: ' . $e);
    respond(['error' => tr('Server error. See the PHP error log for details.')], 500);
}
