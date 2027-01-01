<?php
declare(strict_types=1);

require_once __DIR__ . '/lang.php';

const SCHEMA_VERSION = 10; // version 6 added the column habits.past_years, which is no longer used
const CONFIG_FILE = __DIR__ . '/../config.php';

/** An error whose message can be shown to the user. */
class AppError extends RuntimeException
{
    public function __construct(string $text, string|int ...$values)
    {
        parent::__construct(tr($text, ...$values));
    }
}

function config(): ?array
{
    static $config = false;
    if ($config === false) {
        $config = is_file(CONFIG_FILE) ? require CONFIG_FILE : null;
    }
    return is_array($config) ? $config : null;
}

function connect(array $c): PDO
{
    $dsn = 'mysql:host=' . $c['db_host'] . ';dbname=' . $c['db_name'] . ';charset=utf8mb4';
    if (!empty($c['db_port'])) {
        $dsn .= ';port=' . (int)$c['db_port'];
    }
    return new PDO($dsn, $c['db_user'], $c['db_pass'], [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
        PDO::ATTR_TIMEOUT            => 8,
    ]);
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $pdo = connect(config());
    }
    return $pdo;
}

/** Runs a query; {name} becomes the table name with the prefix from config.php. */
function q(string $sql, array $params = []): PDOStatement
{
    $prefix = config()['db_prefix'] ?? 'hb_';
    $sql = preg_replace('/\{(\w+)\}/', '`' . $prefix . '$1`', $sql);
    $st = db()->prepare($sql);
    $st->execute($params);
    return $st;
}

function setting(string $key): ?string
{
    $v = q('SELECT v FROM {settings} WHERE k = ?', [$key])->fetchColumn();
    return $v === false ? null : (string)$v;
}

function set_setting(string $key, string $value): void
{
    q('INSERT INTO {settings} (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$key, $value]);
}

/** Adapts an existing database after newer files are uploaded. The data stays. */
function migrate(): void
{
    if ((int)setting('schema') >= SCHEMA_VERSION) {
        return;
    }
    if ((int)db()->query("SELECT GET_LOCK('habits_migrate', 20)")->fetchColumn() !== 1) {
        throw new AppError('The database is being updated. Try again in a moment.');
    }
    if ((int)setting('schema') < SCHEMA_VERSION) {
        create_schema(db(), config()['db_prefix'] ?? 'hb_'); // adds missing tables
        q("ALTER TABLE {habits} MODIFY type ENUM('check','count','time','bad','run','tally') NOT NULL");
        q("ALTER TABLE {plans} MODIFY freq ENUM('daily','days','weekly','yearly','monthly') NOT NULL");
        if (!q("SHOW COLUMNS FROM {habits} LIKE 'hidden'")->fetch()) {
            q('ALTER TABLE {habits} ADD hidden TINYINT(1) NOT NULL DEFAULT 0');
            q("UPDATE {habits} SET hidden = 1 WHERE type = 'bad'");
        }
        if (!q("SHOW COLUMNS FROM {habits} LIKE 'more_better'")->fetch()) {
            q('ALTER TABLE {habits} ADD more_better TINYINT(1) NOT NULL DEFAULT 0');
        }
        set_setting('schema', (string)SCHEMA_VERSION);
    }
    db()->query("SELECT RELEASE_LOCK('habits_migrate')")->fetchAll();
}

function create_schema(PDO $pdo, string $prefix): void
{
    $sql = file_get_contents(__DIR__ . '/schema.sql');
    $sql = preg_replace('/^--.*$/m', '', $sql);
    $sql = preg_replace('/\{(\w+)\}/', '`' . $prefix . '$1`', $sql);
    foreach (array_filter(array_map('trim', explode(';', $sql))) as $statement) {
        $pdo->exec($statement);
    }
}
