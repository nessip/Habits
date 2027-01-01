-- {name} is replaced with the table name with its prefix (hb_ by default). install.php creates the tables.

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
  type ENUM('check','count','time','bad','run','tally') NOT NULL,
  unit VARCHAR(16) NOT NULL DEFAULT '',
  step DECIMAL(10,2) NOT NULL DEFAULT 1,
  start_date DATE NOT NULL,
  position INT NOT NULL DEFAULT 0,
  archived TINYINT(1) NOT NULL DEFAULT 0,
  hidden TINYINT(1) NOT NULL DEFAULT 0,
  more_better TINYINT(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Goal and schedule in force from a given day. Changing the goal doesn't affect the history.
-- freq = yearly: target is the total for a calendar year, and a row with active = 0 from January 1 ends the goal.
-- per_week = how many times per period: a week (weekly) or a month (monthly).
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

-- Finished timer sessions; seconds = 0 means a deleted session. started = UNIX milliseconds.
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

-- The running timer (one row at most).
CREATE TABLE IF NOT EXISTS {timer} (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  habit_id INT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  started BIGINT UNSIGNED NOT NULL,
  FOREIGN KEY (habit_id) REFERENCES {habits} (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Every event of a bad habit or a count without a goal (tally), and every addition to a habit with an amount or time (the day total is in entries).
-- at = UNIX milliseconds, amount = 0 means deleted.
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

-- Long timer: runs from start to stop. ended = NULL means a run in progress.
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

-- How many times the app was opened on a given day, on all devices together.
CREATE TABLE IF NOT EXISTS {visits} (
  day DATE NOT NULL PRIMARY KEY,
  count INT UNSIGNED NOT NULL,
  rev INT UNSIGNED NOT NULL,
  KEY rev (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The same visits by hour (0-23, in the time zone of the device). Visits from before schema 8 have no hour, so they are only in visits.
CREATE TABLE IF NOT EXISTS {visit_hours} (
  day DATE NOT NULL,
  hour TINYINT UNSIGNED NOT NULL,
  count INT UNSIGNED NOT NULL,
  rev INT UNSIGNED NOT NULL,
  PRIMARY KEY (day, hour),
  KEY rev (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Ids of the operations already carried out, so that a repeated upload from a phone doubles nothing.
CREATE TABLE IF NOT EXISTS {ops} (
  id CHAR(36) NOT NULL PRIMARY KEY,
  at INT UNSIGNED NOT NULL,
  KEY at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Public dashboards: whoever has the link (link_key) sees the chosen habits without logging in. expires and last_view = UNIX seconds.
CREATE TABLE IF NOT EXISTS {shares} (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  link_key CHAR(32) NOT NULL,
  name VARCHAR(80) NOT NULL,
  hours TINYINT(1) NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  expires INT UNSIGNED NULL,
  tz VARCHAR(64) NOT NULL,
  created INT UNSIGNED NOT NULL,
  views INT UNSIGNED NOT NULL DEFAULT 0,
  last_view INT UNSIGNED NULL,
  UNIQUE KEY link_key (link_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS {share_habits} (
  share_id INT UNSIGNED NOT NULL,
  habit_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (share_id, habit_id),
  FOREIGN KEY (share_id) REFERENCES {shares} (id) ON DELETE CASCADE,
  FOREIGN KEY (habit_id) REFERENCES {habits} (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
