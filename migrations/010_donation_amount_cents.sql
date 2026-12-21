-- Own amounts may have cents ("40,50", as module 3's form allows), so the amount is stored in cents:
-- 500 .. 1 000 000 = 5 .. 10 000 €. SQLite can't change a CHECK in place: new table, copy, swap.
CREATE TABLE donations_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  amount_cents  INTEGER NOT NULL CHECK (amount_cents BETWEEN 500 AND 1000000),
  frequency     TEXT    NOT NULL CHECK (frequency IN ('once', 'monthly')),
  name          TEXT,                            -- empty = anonymous
  email         TEXT    NOT NULL,
  message       TEXT,
  consent       INTEGER NOT NULL CHECK (consent = 1),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO donations_new (id, amount_cents, frequency, name, email, message, consent, created_at)
  SELECT id, amount_eur * 100, frequency, name, email, message, consent, created_at FROM donations;
DROP TABLE donations;
ALTER TABLE donations_new RENAME TO donations;
