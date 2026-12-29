<?php
declare(strict_types=1);

const COOKIE = 'habits_auth';
const DEVICE_COOKIE = 'habits_device';
const TOKEN_TTL = 365 * 86400;  // najdłuższy czas od zalogowania
const TOKEN_IDLE = 90 * 86400;  // najdłuższa przerwa w używaniu
const MIN_PASSWORD = 10;

/** Ciasteczka idą tylko przez HTTPS; wyjątkiem jest test na własnym komputerze. */
function is_local(): bool
{
    return (bool)preg_match('/^(localhost|127\.0\.0\.1)(:\d+)?$/iD', (string)($_SERVER['HTTP_HOST'] ?? ''));
}

function send_cookie(string $value, int $expires, string $name = COOKIE): void
{
    setcookie($name, $value, [
        'expires'  => $expires,
        'path'     => rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'])), '/') . '/',
        'secure'   => !is_local(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

function token_hash(): string
{
    $token = $_COOKIE[COOKIE] ?? '';
    return is_string($token) && $token !== '' ? hash('sha256', $token) : '';
}

/** Do kiedy najdłużej działa logowanie. Data jest częścią tokenu, a baza zna tylko jego skrót, więc nie da się jej zmienić. */
function token_end(): int
{
    // token sprzed tej zmiany nie ma daty: 0 znaczy, że działa, ale już się nie przedłuża
    return preg_match('/^[0-9a-f]{64}-(\d{1,12})$/D', (string)$_COOKIE[COOKIE], $m) ? (int)$m[1] + TOKEN_TTL : 0;
}

function is_logged_in(): bool
{
    $hash = token_hash();
    if ($hash === '') {
        return false;
    }
    $last = q('SELECT last_used FROM {tokens} WHERE hash = ?', [$hash])->fetchColumn();
    if ($last === false || (int)$last < time() - TOKEN_IDLE) {
        return false;
    }
    $end = token_end();
    if ($end && $end < time()) {
        q('DELETE FROM {tokens} WHERE hash = ?', [$hash]);
        return false;
    }
    if ($end && (int)$last < time() - 86400) {
        q('UPDATE {tokens} SET last_used = ? WHERE hash = ?', [time(), $hash]);
    }
    return true;
}

function start_login(): void
{
    $token = bin2hex(random_bytes(32)) . '-' . time();
    q('INSERT INTO {tokens} (hash, last_used) VALUES (?, ?)', [hash('sha256', $token), time()]);
    q('DELETE FROM {tokens} WHERE last_used < ?', [time() - TOKEN_IDLE]);
    send_cookie($token, time() + TOKEN_TTL);
    send_cookie(device_mark(), time() + TOKEN_TTL, DEVICE_COOKIE);
}

/** Klucz limitu prób: adres IPv4 albo cała sieć /64, bo jeden abonent IPv6 ma w niej miliardy adresów. */
function client_key(): string
{
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    $bin = @inet_pton($ip);
    return $bin !== false && strlen($bin) === 16 ? bin2hex(substr($bin, 0, 8)) . '/64' : $ip;
}

/** Znak urządzenia, które już się kiedyś zalogowało. Sam nie daje dostępu, a zmiana hasła go unieważnia. */
function device_mark(): string
{
    return hash_hmac('sha256', 'device', (string)setting('pass_hash'));
}

/** Zapisuje próbę przed sprawdzeniem hasła, więc wiele żądań naraz nie ominie limitu. */
function count_attempt(string $who, bool $stranger): void
{
    q('DELETE FROM {login_attempts} WHERE at < ?', [time() - 900]);
    q('INSERT INTO {login_attempts} (ip, at) VALUES (?, ?)', [$who, time()]);
    $id = db()->lastInsertId();
    $mine = (int)q('SELECT COUNT(*) FROM {login_attempts} WHERE ip = ?', [$who])->fetchColumn();
    $all = $stranger ? (int)q('SELECT COUNT(*) FROM {login_attempts}')->fetchColumn() : 0;
    if ($mine > 8 || $all > 300) {
        q('DELETE FROM {login_attempts} WHERE id = ?', [$id]);
        throw new AppError('Za dużo prób. Spróbuj ponownie za 15 minut.');
    }
}

function forget_attempts(string $who): void
{
    q('DELETE FROM {login_attempts} WHERE ip = ?', [$who]);
}

function login(string $password): void
{
    // znane urządzenie ma osobny limit, więc cudze próby nie zablokują właściciela
    $mark = $_COOKIE[DEVICE_COOKIE] ?? '';
    $known = is_string($mark) && hash_equals(device_mark(), $mark);
    $who = $known ? 'device' : client_key();
    count_attempt($who, !$known);

    if (!password_verify($password, (string)setting('pass_hash'))) {
        // Awaryjny reset: 'reset_password' => 'nowe hasło' w config.php. Każde takie hasło działa tylko raz.
        $reset = (string)(config()['reset_password'] ?? '');
        if ($reset === '' || !hash_equals($reset, $password)) {
            throw new AppError('Nieprawidłowe hasło.');
        }
        if (password_verify($reset, (string)setting('reset_used'))) {
            throw new AppError('To hasło awaryjne było już użyte. Wpisz w config.php inne.');
        }
        set_setting('reset_used', password_hash($reset, PASSWORD_DEFAULT));
        set_setting('pass_hash', password_hash($password, PASSWORD_DEFAULT));
        widget_key_off();
        q('DELETE FROM {tokens}'); // nowe hasło wylogowuje wszystkie urządzenia
    }
    forget_attempts($who);
    start_login();
}

function change_password(string $old, string $new): void
{
    count_attempt('change', false);
    if (!password_verify($old, (string)setting('pass_hash'))) {
        throw new AppError('Obecne hasło jest nieprawidłowe.');
    }
    forget_attempts('change');
    check_password($new);
    set_setting('pass_hash', password_hash($new, PASSWORD_DEFAULT));
    logout_others();
    send_cookie(device_mark(), time() + TOKEN_TTL, DEVICE_COOKIE);
}

function check_password(string $password): void
{
    if (mb_strlen($password) < MIN_PASSWORD) {
        throw new AppError('Hasło musi mieć co najmniej ' . MIN_PASSWORD . ' znaków.');
    }
    if (strlen($password) > 72 || str_contains($password, "\0")) { // dalszych znaków bcrypt nie sprawdza
        throw new AppError('Hasło jest za długie (najwyżej 72 znaki, polskie litery liczą się podwójnie).');
    }
}

function logout(): void
{
    q('DELETE FROM {tokens} WHERE hash = ?', [token_hash()]);
    send_cookie('', 1);
}

function logout_others(): void
{
    q('DELETE FROM {tokens} WHERE hash <> ?', [token_hash()]);
    widget_key_off();
}

/** Klucz widgetu: 256 losowych bitów, w bazie tylko skrót. Nowy unieważnia poprzedni. */
function widget_key_new(): string
{
    $key = bin2hex(random_bytes(32));
    set_setting('widget_key', hash('sha256', $key));
    return $key;
}

function widget_key_ok(string $key): bool
{
    $hash = setting('widget_key');
    return $hash !== null && $key !== '' && hash_equals($hash, hash('sha256', $key));
}

function widget_key_off(): void
{
    q("DELETE FROM {settings} WHERE k = 'widget_key'");
}
