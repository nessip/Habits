-- {nazwa} jest zamieniane na nazwę z prefiksem (domyślnie hb_). Tabele zakłada install.php.

CREATE TABLE IF NOT EXISTS {settings} (
  k VARCHAR(40) NOT NULL PRIMARY KEY,
  v TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {tokens} (
  hash CHAR(64) NOT NULL PRIMARY KEY,
  last_used INT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {login_attempts} (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ip VARCHAR(45) NOT NULL,
  at INT UNSIGNED NOT NULL,
  KEY at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {habits} (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  icon VARCHAR(32) NOT NULL,
  color CHAR(7) NOT NULL,
  type ENUM('check','count','time','bad','run') NOT NULL,
  unit VARCHAR(16) NOT NULL DEFAULT '',
  step DECIMAL(10,2) NOT NULL DEFAULT 1,
  start_date DATE NOT NULL,
  position INT NOT NULL DEFAULT 0,
  archived TINYINT(1) NOT NULL DEFAULT 0,
  hidden TINYINT(1) NOT NULL DEFAULT 0,
  more_better TINYINT(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cel i harmonogram obowiązujące od danego dnia. Zmiana celu nie psuje historii.
-- freq = yearly: target to suma na rok kalendarzowy, a wiersz z active = 0 od 1 stycznia zamyka cel.
-- per_week = ile razy w okresie: w tygodniu (weekly) albo w miesiącu (monthly).
CREATE TABLE IF NOT EXISTS {plans} (
  habit_id INT UNSIGNED NOT NULL,
  valid_from DATE NOT NULL,
  target DECIMAL(10,2) NOT NULL,
  freq ENUM('daily','days','weekly','yearly','monthly') NOT NULL,
  days TINYINT UNSIGNED NOT NULL DEFAULT 127,
  per_week TINYINT UNSIGNED NOT NULL DEFAULT 7,
  active TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (habit_id, valid_from),
  FOREIGN KEY (habit_id) REFERENCES {habits} (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {entries} (
  habit_id INT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  value DECIMAL(12,3) NOT NULL DEFAULT 0,
  skipped TINYINT(1) NOT NULL DEFAULT 0,
  rev INT UNSIGNED NOT NULL,
  PRIMARY KEY (habit_id, day),
  KEY rev (rev),
  FOREIGN KEY (habit_id) REFERENCES {habits} (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Zakończone sesje timera; seconds = 0 oznacza sesję usuniętą. started = milisekundy UNIX.
CREATE TABLE IF NOT EXISTS {sessions} (
  habit_id INT UNSIGNED NOT NULL,
  started BIGINT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  seconds INT UNSIGNED NOT NULL,
  rev INT UNSIGNED NOT NULL,
  PRIMARY KEY (habit_id, started),
  KEY rev (rev),
  FOREIGN KEY (habit_id) REFERENCES {habits} (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Działający timer (najwyżej jeden wiersz).
CREATE TABLE IF NOT EXISTS {timer} (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  habit_id INT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  started BIGINT UNSIGNED NOT NULL,
  FOREIGN KEY (habit_id) REFERENCES {habits} (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Każde zdarzenie złego nawyku oraz każde dodanie w nawyku z ilością lub czasem (suma dnia jest w entries).
-- at = milisekundy UNIX, amount = 0 oznacza usunięte.
CREATE TABLE IF NOT EXISTS {events} (
  habit_id INT UNSIGNED NOT NULL,
  at BIGINT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  rev INT UNSIGNED NOT NULL,
  PRIMARY KEY (habit_id, at),
  KEY rev (rev),
  FOREIGN KEY (habit_id) REFERENCES {habits} (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Licznik przerwy: pomiary od startu do stopu. ended = NULL oznacza trwający pomiar.
CREATE TABLE IF NOT EXISTS {runs} (
  habit_id INT UNSIGNED NOT NULL,
  started BIGINT UNSIGNED NOT NULL,
  ended BIGINT UNSIGNED NULL,
  deleted TINYINT(1) NOT NULL DEFAULT 0,
  rev INT UNSIGNED NOT NULL,
  PRIMARY KEY (habit_id, started),
  KEY rev (rev),
  FOREIGN KEY (habit_id) REFERENCES {habits} (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ile razy danego dnia otwarto aplikację, razem ze wszystkich urządzeń.
CREATE TABLE IF NOT EXISTS {visits} (
  day DATE NOT NULL PRIMARY KEY,
  count INT UNSIGNED NOT NULL,
  rev INT UNSIGNED NOT NULL,
  KEY rev (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Identyfikatory wykonanych operacji: ponowna wysyłka z telefonu niczego nie zdubluje.
CREATE TABLE IF NOT EXISTS {ops} (
  id CHAR(36) NOT NULL PRIMARY KEY,
  at INT UNSIGNED NOT NULL,
  KEY at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
