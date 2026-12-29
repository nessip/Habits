<?php
declare(strict_types=1);

ini_set('display_errors', '0');
if (PHP_VERSION_ID < 80000) {
    exit('PHP 8.0 or later is required. Potrzebne jest PHP 8.0 lub nowsze.');
}
require __DIR__ . '/lib/lang.php';
lang(browser_lang());
lang(is_string($_GET['lang'] ?? null) ? $_GET['lang'] : null);
if (!extension_loaded('pdo_mysql') || !extension_loaded('mbstring')) {
    exit(tr('PHP 8.0 or later with the pdo_mysql and mbstring extensions is required. Change the PHP version in your hosting panel.'));
}
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/auth.php';

if (config()) {
    header('Location: ./');
    exit;
}

/** The code in a file on the server proves that the owner is installing, not a stranger. */
const CODE_FILE = __DIR__ . '/lib/install-code.php';
if (!is_file(CODE_FILE)) {
    @file_put_contents(CODE_FILE, '<?php // ' . bin2hex(random_bytes(8)) . "\n");
}
$code_ok = preg_match('~^<\?php // (\S{10,64})\s*$~D', (string)@file_get_contents(CODE_FILE), $m) ? $m[1] : '';

$error = '';
$manual = '';
$f = array_map(static fn($v) => is_string($v) ? $v : '', $_POST) + ['db_host' => 'localhost', 'db_name' => '', 'db_user' => '', 'db_prefix' => 'hb_'];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    try {
        if ($code_ok === '' || !hash_equals($code_ok, trim($f['code'] ?? ''))) {
            throw new AppError('Wrong installation code. Copy it from the file lib/install-code.php on the server.');
        }
        $pass = $f['password'] ?? '';
        check_password($pass);
        if ($pass !== ($f['password2'] ?? '')) {
            throw new AppError("The app passwords don't match.");
        }
        if (!preg_match('/^[a-z0-9_]{0,20}$/i', $f['db_prefix'])) {
            throw new AppError('The table prefix may contain only letters, digits and underscores.');
        }
        [$host, $port] = array_pad(explode(':', trim($f['db_host']), 2), 2, '');
        if (!preg_match('/^[\w.\-]+$/', $host) || !preg_match('/^\d*$/', $port) || !preg_match('/^[\w\-]+$/', trim($f['db_name']))) {
            throw new AppError('Check the server address and the database name.');
        }
        $config = [
            'db_host'   => $host,
            'db_port'   => $port,
            'db_name'   => trim($f['db_name']),
            'db_user'   => trim($f['db_user']),
            'db_pass'   => $f['db_pass'] ?? '',
            'db_prefix' => $f['db_prefix'],
        ];
        try {
            $pdo = connect($config);
        } catch (PDOException $e) {
            throw new AppError('Could not connect to the database: {0}', $e->getMessage());
        }
        try {
            create_schema($pdo, $config['db_prefix']);
        } catch (PDOException $e) {
            throw new AppError('Could not create the tables: {0}', $e->getMessage());
        }
        // INSERT IGNORE: installing again on an existing database keeps the data and changes only the password
        $settings = '`' . $config['db_prefix'] . 'settings`';
        $pdo->exec("INSERT IGNORE INTO $settings (k, v) VALUES ('rev', '1'), ('reset_rev', '0'), ('schema', '" . SCHEMA_VERSION . "')");
        $pdo->prepare("INSERT IGNORE INTO $settings (k, v) VALUES ('prefs', ?)")->execute([json_encode(['lang' => lang()])]);
        $pdo->prepare("REPLACE INTO $settings (k, v) VALUES ('pass_hash', ?)")->execute([password_hash($pass, PASSWORD_DEFAULT)]);

        $code = "<?php\n// " . tr('Access details. Do not share this file.') . "\n// "
              . tr("Forgotten password: add 'reset_password' => 'new password', log in with it and remove this line.") . "\n"
              . 'return ' . var_export($config, true) . ";\n";
        umask(0077); // the file with the database password is readable only by the owner from the start
        if (@file_put_contents(CONFIG_FILE, $code) === false) {
            $manual = $code;
        } else {
            @chmod(CONFIG_FILE, 0600);
            @unlink(CODE_FILE);
            header('Location: ./');
            exit;
        }
    } catch (AppError $e) {
        $error = $e->getMessage();
    }
}
$h = static fn(?string $s) => htmlspecialchars((string)$s, ENT_QUOTES);
?>
<!doctype html>
<html lang="<?= lang() ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title><?= tr('Installation') ?> · Habits</title>
<link rel="stylesheet" href="css/app.css">
<link rel="stylesheet" href="css/theme.css">
</head>
<body>
<main class="auth">
<?php if ($manual): ?>
  <h1><?= tr('One more step') ?></h1>
  <p><?= tr('The database is ready, but the server doesn\'t allow saving the file. Create a file named <b>config.php</b> in this folder with the content below, then <a href="./">open the app</a>.') ?></p>
  <textarea rows="14" readonly><?= $h($manual) ?></textarea>
<?php else: ?>
  <p class="muted"><?= lang() === 'pl' ? 'Polski · <a href="?lang=en">English</a>' : '<a href="?lang=pl">Polski</a> · English' ?></p>
  <h1><?= tr('Installation') ?></h1>
  <p class="muted"><?= tr('Enter the MariaDB database details from your hosting panel and choose a password for the app.') ?></p>
  <?php if ($error): ?><p class="error" role="alert"><?= $h($error) ?></p><?php endif ?>
  <form method="post" class="form">
    <label><?= tr('Installation code') ?><input name="code" required autocomplete="off" value="<?= $h($f['code'] ?? '') ?>"></label>
    <p class="hint"><?= $code_ok !== '' ? tr('Open <b>lib/install-code.php</b> over FTP or in the file manager and copy the text after the // characters.')
      : tr('Create the file <b>lib/install-code.php</b> on the server with one line: <b>&lt;?php // any-code-you-like</b> (at least 10 characters, no spaces) and enter that code here.') ?></p>
    <label><?= tr('Database server') ?><input name="db_host" required value="<?= $h($f['db_host']) ?>"></label>
    <label><?= tr('Database name') ?><input name="db_name" required value="<?= $h($f['db_name']) ?>"></label>
    <label><?= tr('Database user') ?><input name="db_user" required autocomplete="off" value="<?= $h($f['db_user']) ?>"></label>
    <label><?= tr('Database password') ?><input name="db_pass" type="password" autocomplete="off"></label>
    <label><?= tr('Table prefix') ?><input name="db_prefix" value="<?= $h($f['db_prefix']) ?>"></label>
    <hr>
    <label><?= tr('App password (min. {0} characters)', MIN_PASSWORD) ?><input name="password" type="password" minlength="<?= MIN_PASSWORD ?>" required autocomplete="new-password"></label>
    <label><?= tr('Repeat password') ?><input name="password2" type="password" required autocomplete="new-password"></label>
    <button class="btn primary"><?= tr('Install') ?></button>
  </form>
<?php endif ?>
</main>
</body>
</html>
