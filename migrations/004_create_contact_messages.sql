CREATE TABLE contact_messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL,
  topic         TEXT    NOT NULL,
  expedition_id INTEGER REFERENCES expeditions (id) ON DELETE SET NULL,
  message       TEXT    NOT NULL,
  consent       INTEGER NOT NULL CHECK (consent = 1),
  is_read       INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
