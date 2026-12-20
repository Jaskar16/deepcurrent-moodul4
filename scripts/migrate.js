// Runs every migrations/NNN_*.sql file that has not run yet, in order, each in a transaction.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../src/config.js';
import { openDb } from '../src/db.js';

export function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    run_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  const dir = path.join(ROOT, 'migrations');
  const files = fs.readdirSync(dir).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  const isDone = db.prepare('SELECT 1 FROM schema_migrations WHERE name = ?');
  const markDone = db.prepare('INSERT INTO schema_migrations (name) VALUES (?)');

  const ran = [];
  for (const file of files) {
    if (isDone.get(file)) continue;
    // The SQL comes from our own files in the repo, never from user input.
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      markDone.run(file);
    })();
    ran.push(file);
  }
  return ran;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb();
  const ran = migrate(db);
  console.log(ran.length ? `Ran ${ran.length} migration(s):\n  ${ran.join('\n  ')}` : 'Database is up to date.');
  db.close();
}
