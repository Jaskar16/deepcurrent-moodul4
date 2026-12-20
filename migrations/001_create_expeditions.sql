CREATE TABLE expeditions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  name              TEXT    NOT NULL,
  slug              TEXT    NOT NULL UNIQUE,
  category          TEXT    NOT NULL,
  short_description TEXT    NOT NULL,
  description       TEXT    NOT NULL,
  location          TEXT    NOT NULL,
  region            TEXT    NOT NULL,          -- ocean, e.g. "Atlandi ookean"
  coordinates       TEXT,
  depth_m           INTEGER NOT NULL CHECK (depth_m BETWEEN 0 AND 11000),
  duration_days     INTEGER NOT NULL CHECK (duration_days > 0),
  price_eur         INTEGER NOT NULL CHECK (price_eur >= 0),
  start_date        TEXT    NOT NULL,          -- ISO date YYYY-MM-DD
  end_date          TEXT    NOT NULL CHECK (end_date >= start_date),
  seats_total       INTEGER NOT NULL DEFAULT 0 CHECK (seats_total >= 0),
  seats_free        INTEGER NOT NULL DEFAULT 0 CHECK (seats_free >= 0 AND seats_free <= seats_total),
  difficulty        TEXT,
  featured          INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  popular           INTEGER NOT NULL DEFAULT 0 CHECK (popular IN (0, 1)),
  published         INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1)),
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_expeditions_category ON expeditions (category);
CREATE INDEX idx_expeditions_start_date ON expeditions (start_date);
