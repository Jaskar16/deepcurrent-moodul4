// docs/dump.sql loads into an empty SQLite database and matches the current migrations and seed.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { tempDir, removeDir, check } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('docs/dump.sql loads and is up to date', async (t) => {
  const dir = tempDir();
  const db = openDb(path.join(dir, 'from-dump.db'));
  t.after(() => {
    db.close();
    removeDir(dir);
  });
  db.exec(fs.readFileSync(path.join(ROOT, 'docs/dump.sql'), 'utf8')); // our own file, not user input
  const n = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  await check(t, 'Dump loads: 6 expeditions, 18 images, 1 admin', n('expeditions') === 6 && n('expedition_images') === 18 && n('admins') === 1,
    `${n('expeditions')} / ${n('expedition_images')} / ${n('admins')}`);
  const migrations = fs.readdirSync(path.join(ROOT, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
  const done = db.prepare('SELECT name FROM schema_migrations ORDER BY name').all().map((r) => r.name);
  await check(t, 'Dump includes every migration (rerun npm run dump after adding one)', done.join() === migrations.join(), `${done.length} of ${migrations.length}`);
  // Content fix carried over from module 3: "meripurgid" (sea cucumbers), never the old typo.
  const text = db.prepare("SELECT description AS t FROM expeditions UNION ALL SELECT alt FROM expedition_images").all().map((r) => r.t).join('\n');
  await check(t, 'Dump says "meripurgid" and not "meripurad"', /meripurgid/.test(text) && !/meripurad/.test(text),
    `meripurgid ${(text.match(/meripurgid/g) || []).length}, meripurad ${(text.match(/meripurad/g) || []).length}`);
});
