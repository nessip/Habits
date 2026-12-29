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
    exit(tr('Potrzebne jest PHP 8.0 lub nowsze z rozszerzeniami pdo_mysql i mbstring. Zmień wersję PHP w panelu hostingu.'));
}
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/auth.php';

if (config()) {
    header('Location: ./');
    exit;
}

/** Kod w pliku na serwerze potwierdza, że instaluje właściciel, a nie ktoś obcy. */
const CODE_FILE = __DIR__ . '/lib/kod-instalacji.php';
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
            throw new AppError('Nieprawidłowy kod instalacji. Skopiuj go z pliku lib/kod-instalacji.php na serwerze.');
        }
        $pass = $f['password'] ?? '';
        check_password($pass);
        if ($pass !== ($f['password2'] ?? '')) {
            throw new AppError('Hasła do aplikacji się różnią.');
        }
        if (!preg_match('/^[a-z0-9_]{0,20}$/i', $f['db_prefix'])) {
            throw new AppError('Prefiks tabel może zawierać tylko litery, cyfry i podkreślenie.');
        }
        [$host, $port] = array_pad(explode(':', trim($f['db_host']), 2), 2, '');
        if (!preg_match('/^[\w.\-]+$/', $host) || !preg_match('/^\d*$/', $port) || !preg_match('/^[\w\-]+$/', trim($f['db_name']))) {
            throw new AppError('Sprawdź adres serwera i nazwę bazy.');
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
            throw new AppError('Nie udało się połączyć z bazą: {0}', $e->getMessage());
        }
        try {
            create_schema($pdo, $config['db_prefix']);
        } catch (PDOException $e) {
            throw new AppError('Nie udało się założyć tabel: {0}', $e->getMessage());
        }
        // INSERT IGNORE: ponowna instalacja na istniejącej bazie zachowuje dane, zmienia tylko hasło
        $settings = '`' . $config['db_prefix'] . 'settings`';
        $pdo->exec("INSERT IGNORE INTO $settings (k, v) VALUES ('rev', '1'), ('reset_rev', '0'), ('schema', '" . SCHEMA_VERSION . "')");
        $pdo->prepare("INSERT IGNORE INTO $settings (k, v) VALUES ('prefs', ?)")->execute([json_encode(['lang' => lang()])]);
        $pdo->prepare("REPLACE INTO $settings (k, v) VALUES ('pass_hash', ?)")->execute([password_hash($pass, PASSWORD_DEFAULT)]);

        $code = "<?php\n// " . tr('Dane dostępowe. Nie udostępniaj tego pliku.') . "\n// "
              . tr("Zapomniane hasło: dopisz 'reset_password' => 'nowe hasło', zaloguj się nim i usuń ten wpis.") . "\n"
              . 'return ' . var_export($config, true) . ";\n";
        umask(0077); // plik z hasłem do bazy od początku tylko dla właściciela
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
<title><?= tr('Instalacja') ?> · Habits</title>
<link rel="stylesheet" href="css/app.css">
</head>
<body>
<main class="auth">
<?php if ($manual): ?>
  <h1><?= tr('Jeszcze jeden krok') ?></h1>
  <p><?= tr('Baza jest gotowa, ale serwer nie pozwala zapisać pliku. Utwórz w tym folderze plik <b>config.php</b> z taką treścią, a potem <a href="./">otwórz aplikację</a>.') ?></p>
  <textarea rows="14" readonly><?= $h($manual) ?></textarea>
<?php else: ?>
  <p class="muted"><?= lang() === 'pl' ? 'Polski · <a href="?lang=en">English</a>' : '<a href="?lang=pl">Polski</a> · English' ?></p>
  <h1><?= tr('Instalacja') ?></h1>
  <p class="muted"><?= tr('Podaj dane bazy MariaDB z panelu hostingu i wymyśl hasło do aplikacji.') ?></p>
  <?php if ($error): ?><p class="error" role="alert"><?= $h($error) ?></p><?php endif ?>
  <form method="post" class="form">
    <label><?= tr('Kod instalacji') ?><input name="code" required autocomplete="off" value="<?= $h($f['code'] ?? '') ?>"></label>
    <p class="hint"><?= $code_ok !== '' ? tr('Otwórz przez FTP lub menedżer plików <b>lib/kod-instalacji.php</b> i przepisz ciąg po znakach //.')
      : tr('Utwórz na serwerze plik <b>lib/kod-instalacji.php</b> z jednym wierszem: <b>&lt;?php // twoj-dowolny-kod</b> (co najmniej 10 znaków, bez spacji) i wpisz tu ten kod.') ?></p>
    <label><?= tr('Serwer bazy') ?><input name="db_host" required value="<?= $h($f['db_host']) ?>"></label>
    <label><?= tr('Nazwa bazy') ?><input name="db_name" required value="<?= $h($f['db_name']) ?>"></label>
    <label><?= tr('Użytkownik bazy') ?><input name="db_user" required autocomplete="off" value="<?= $h($f['db_user']) ?>"></label>
    <label><?= tr('Hasło do bazy') ?><input name="db_pass" type="password" autocomplete="off"></label>
    <label><?= tr('Prefiks tabel') ?><input name="db_prefix" value="<?= $h($f['db_prefix']) ?>"></label>
    <hr>
    <label><?= tr('Hasło do aplikacji (min. {0} znaków)', MIN_PASSWORD) ?><input name="password" type="password" minlength="<?= MIN_PASSWORD ?>" required autocomplete="new-password"></label>
    <label><?= tr('Powtórz hasło') ?><input name="password2" type="password" required autocomplete="new-password"></label>
    <button class="btn primary"><?= tr('Zainstaluj') ?></button>
  </form>
<?php endif ?>
</main>
</body>
</html>
