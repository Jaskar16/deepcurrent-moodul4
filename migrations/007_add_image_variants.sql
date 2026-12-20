-- Where an image's files live and which widths exist.
-- source 'seed'   = public/images/expeditions/<file>-<width>.webp (copied by npm run assets)
-- source 'upload' = uploads/expeditions/<file>-<width>.webp (made by sharp on upload, git-ignored)
ALTER TABLE expedition_images ADD COLUMN source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed', 'upload'));
ALTER TABLE expedition_images ADD COLUMN widths TEXT NOT NULL DEFAULT '800,1600';
