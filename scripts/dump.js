// Writes docs/dump.sql: the full schema + seed data, made from a fresh throwaway database
// (migrations + seed), so it never contains real admin data or sessions.
// The admin in the dump is the .env.example one (admin@example.com / change-me-too, bcrypt hash).
// Run again after any new migration or seed change: npm run dump
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../src/config.js';
import { openDb } from '../src/db.js';
import { migrate } from './migrate.js';
import { seedExpeditions, seedAdmin } from './seed.js';

const literal = (v) =>
  v === null ? 'NULL' : typeof v === 'number' || typeof v === 'bigint' ? String(v) : `'${String(v).replaceAll("'", "''")}'`;

export function dumpSql(db) {
  const objects = db
    .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all();
  const out = [
    '-- DeepCurrent database dump (SQLite): schema + seed data.',
    '-- Made by `npm run dump` (scripts/dump.js) from a fresh migrate + seed. Load: sqlite3 new.db < docs/dump.sql',
    '-- Admin: admin@example.com / change-me-too (bcrypt hash below). Change it after loading.',
    'PRAGMA foreign_keys = OFF;',
    'BEGIN TRANSACTION;',
  ];
  for (const o of objects.filter((x) => x.type === 'table')) {
    out.push('', `${o.sql};`);
    const cols = db.prepare(`PRAGMA table_info(${literal(o.name)})`).all().map((c) => c.name);
    // Table names come from sqlite_master (our own schema), not from user input.
    for (const row of db.prepare(`SELECT * FROM "${o.name}" ORDER BY rowid`).raw().all()) {
      out.push(`INSERT INTO "${o.name}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${row.map(literal).join(', ')});`);
    }
  }
  for (const o of objects.filter((x) => x.type !== 'table')) out.push('', `${o.sql};`);
  out.push('', 'COMMIT;', 'PRAGMA foreign_keys = ON;', '');
  return out.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-dump-'));
  const db = openDb(path.join(dir, 'dump.db'));
  migrate(db);
  seedExpeditions(db);
  seedAdmin(db, 'admin@example.com', 'change-me-too');
  const sql = dumpSql(db);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs/dump.sql'), sql, 'utf8');
  console.log(`Wrote docs/dump.sql (${sql.split('\n').length} lines).`);
}
