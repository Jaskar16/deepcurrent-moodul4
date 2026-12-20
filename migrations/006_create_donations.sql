CREATE TABLE donations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  amount_eur  INTEGER NOT NULL CHECK (amount_eur BETWEEN 5 AND 10000),
  frequency   TEXT    NOT NULL CHECK (frequency IN ('once', 'monthly')),
  name        TEXT,                            -- empty = anonymous
  email       TEXT    NOT NULL,
  message     TEXT,
  consent     INTEGER NOT NULL CHECK (consent = 1),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
