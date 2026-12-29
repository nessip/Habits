<?php
declare(strict_types=1);

const COOKIE = 'habits_auth';
const DEVICE_COOKIE = 'habits_device';
const TOKEN_TTL = 365 * 86400;  // the longest time since logging in
const TOKEN_IDLE = 90 * 86400;  // the longest break in use
const MIN_PASSWORD = 10;

/** Cookies are sent only over HTTPS, except when testing on your own computer. */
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

/** Until when a login works at most. The date is part of the token and the database knows only its hash, so it can't be changed. */
function token_end(): int
{
    // a token from before this change has no date: 0 means that it works but is no longer extended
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

/** Key of the attempt limit: an IPv4 address or a whole /64 network, because one IPv6 subscriber has billions of addresses in it. */
function client_key(): string
{
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    $bin = @inet_pton($ip);
    return $bin !== false && strlen($bin) === 16 ? bin2hex(substr($bin, 0, 8)) . '/64' : $ip;
}

/** Mark of a device that has logged in before. It gives no access by itself, and changing the password cancels it. */
function device_mark(): string
{
    return hash_hmac('sha256', 'device', (string)setting('pass_hash'));
}

/** Records the attempt before checking the password, so many requests at once can't get around the limit. */
function count_attempt(string $who, bool $stranger): void
{
    q('DELETE FROM {login_attempts} WHERE at < ?', [time() - 900]);
    q('INSERT INTO {login_attempts} (ip, at) VALUES (?, ?)', [$who, time()]);
    $id = db()->lastInsertId();
    $mine = (int)q('SELECT COUNT(*) FROM {login_attempts} WHERE ip = ?', [$who])->fetchColumn();
    $all = $stranger ? (int)q('SELECT COUNT(*) FROM {login_attempts}')->fetchColumn() : 0;
    if ($mine > 8 || $all > 300) {
        q('DELETE FROM {login_attempts} WHERE id = ?', [$id]);
        throw new AppError('Too many attempts. Try again in 15 minutes.');
    }
}

function forget_attempts(string $who): void
{
    q('DELETE FROM {login_attempts} WHERE ip = ?', [$who]);
}

function login(string $password): void
{
    // a known device has its own limit, so attempts by strangers won't lock the owner out
    $mark = $_COOKIE[DEVICE_COOKIE] ?? '';
    $known = is_string($mark) && hash_equals(device_mark(), $mark);
    $who = $known ? 'device' : client_key();
    count_attempt($who, !$known);

    if (!password_verify($password, (string)setting('pass_hash'))) {
        // Emergency reset: 'reset_password' => 'new password' in config.php. Each such password works only once.
        $reset = (string)(config()['reset_password'] ?? '');
        if ($reset === '' || !hash_equals($reset, $password)) {
            throw new AppError('Wrong password.');
        }
        if (password_verify($reset, (string)setting('reset_used'))) {
            throw new AppError('This emergency password has already been used. Put a different one in config.php.');
        }
        set_setting('reset_used', password_hash($reset, PASSWORD_DEFAULT));
        set_setting('pass_hash', password_hash($password, PASSWORD_DEFAULT));
        widget_key_off();
        q('DELETE FROM {tokens}'); // a new password logs out all devices
    }
    forget_attempts($who);
    start_login();
}

function change_password(string $old, string $new): void
{
    count_attempt('change', false);
    if (!password_verify($old, (string)setting('pass_hash'))) {
        throw new AppError('The current password is wrong.');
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
        throw new AppError('The password must have at least {0} characters.', MIN_PASSWORD);
    }
    if (strlen($password) > 72 || str_contains($password, "\0")) { // bcrypt ignores any further characters
        throw new AppError('The password is too long (72 characters at most, accented letters count double).');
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

/** Widget key: 256 random bits, only the hash is stored. A new key cancels the previous one. */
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
