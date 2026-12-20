CREATE TABLE expedition_images (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  expedition_id INTEGER NOT NULL REFERENCES expeditions (id) ON DELETE CASCADE,
  file          TEXT    NOT NULL,              -- file name stem, e.g. "02-exp-vents"
  alt           TEXT    NOT NULL DEFAULT '',
  sort          INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_expedition_images_expedition ON expedition_images (expedition_id, sort);
