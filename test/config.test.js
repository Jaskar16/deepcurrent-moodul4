// Secrets live only in .env: without SESSION_SECRET the server must refuse to start.
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tempDir, removeDir, check } from './helpers.js';
import { openDb } from '../src/db.js';
import { migrate } from '../scripts/migrate.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runServer(t, extraEnv) {
  const dir = tempDir();
  t.after(() => removeDir(dir));
  const db = openDb(path.join(dir, 'x.db'));
  migrate(db);
  db.close();
  const env = { ...process.env, PORT: '0', DB_FILE: path.join(dir, 'x.db'), ENV_FILE: path.join(dir, 'no-such.env'), ...extraEnv };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  // If the server does start, it keeps running: the timeout ends it (error code ETIMEDOUT).
  return spawnSync(process.execPath, ['src/server.js'], { cwd: ROOT, env, encoding: 'utf8', timeout: 8000 });
}

test('server refuses to start without SESSION_SECRET', async (t) => {
  const r = runServer(t, { SESSION_SECRET: undefined });
  await check(t, 'No SESSION_SECRET -> exits with an error naming it', r.status !== 0 && r.status !== null && /Missing SESSION_SECRET/.test(r.stderr),
    `exit ${r.status}, signal ${r.signal}, stderr: ${r.stderr.split('\n').find((l) => l.includes('Missing')) ?? r.stderr.slice(0, 120)}`);
});

test('the same server starts when SESSION_SECRET is set (the check above can fail)', async (t) => {
  const r = runServer(t, { SESSION_SECRET: 'a-test-secret-0123456789' });
  // Still running when the time is up. How it then ends differs: Linux lets it shut down (exit 0), Windows kills it (no exit code).
  await check(t, 'With SESSION_SECRET -> keeps running until killed', r.error?.code === 'ETIMEDOUT' && /DeepCurrent back-end/.test(r.stdout), `exit ${r.status}, signal ${r.signal}, ${r.error?.code}`);
});
