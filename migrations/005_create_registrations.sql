CREATE TABLE registrations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  expedition_id INTEGER NOT NULL REFERENCES expeditions (id) ON DELETE RESTRICT,
  participants  INTEGER NOT NULL CHECK (participants BETWEEN 1 AND 4),
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL,
  phone         TEXT,
  experience    TEXT    NOT NULL CHECK (experience IN ('algaja', 'moningane', 'kogenud')),
  notes         TEXT,
  adult         INTEGER NOT NULL CHECK (adult = 1),
  consent       INTEGER NOT NULL CHECK (consent = 1),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_registrations_expedition ON registrations (expedition_id);
