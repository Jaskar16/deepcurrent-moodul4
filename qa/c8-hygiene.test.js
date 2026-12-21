// Criterion 8: secrets and repo hygiene (runs against this checkout's git data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.js';

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tracked = git('ls-files').split('\n').filter(Boolean);

test('C8.1 .env, databases, outbox mails, uploads, seed images and node_modules are not tracked', () => {
  const bad = tracked.filter((f) => /(^|\/)\.env$/.test(f) || /\.(db|db-wal|db-shm|db-journal|sqlite|sqlite3|eml)$/i.test(f) || /^data\//.test(f) || /^uploads\//.test(f) || /^node_modules\//.test(f) || /^public\/images\/expeditions\//.test(f) || /\.pem$|\.key$/i.test(f));
  assert.deepEqual(bad, []);
  assert.ok(tracked.includes('.env.example'), 'good state: .env.example is tracked');
  assert.ok(tracked.includes('package-lock.json'));
});

test('C8.2 .gitignore covers .env, db files, data/, uploads/ (git check-ignore)', () => {
  for (const p of ['.env', 'data/deepcurrent.db', 'data/outbox/x.eml', 'uploads/expeditions/a-800.webp', 'x.db-wal', 'node_modules/x']) {
    const out = execFileSync('git', ['check-ignore', p], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    assert.equal(out, p);
  }
  const dockerignore = fs.readFileSync(path.join(ROOT, '.dockerignore'), 'utf8');
  for (const w of ['.env', 'data', 'uploads', 'node_modules']) assert.ok(dockerignore.includes(w), `.dockerignore lacks ${w}`);
});

test('C8.3 .env.example holds placeholders only (no long random secret, no real SMTP credentials, no real address)', () => {
  const lines = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l));
  const env = Object.fromEntries(lines.map((l) => [l.split('=')[0], l.slice(l.indexOf('=') + 1)]));
  assert.equal(env.SESSION_SECRET, 'change-me');
  assert.equal(env.SMTP_HOST, ''); assert.equal(env.SMTP_USER, ''); assert.equal(env.SMTP_PASS, '');
  assert.equal(env.ADMIN_PASSWORD, 'change-me-too');
  for (const [k, v] of Object.entries(env)) assert.ok(!/^[0-9a-f]{32,}$/i.test(v) && !/^[A-Za-z0-9+/=]{40,}$/.test(v), `${k} looks like a real secret`);
  assert.match(env.ADMIN_EMAIL, /@example\.com$/);
  assert.match(env.MAIL_TO, /\.example$/);
});

test('C8.4 no secret-looking strings in any tracked text file (keys, tokens, bcrypt hashes outside the dump, private keys)', () => {
  const hits = [];
  for (const f of tracked) {
    if (/\.(png|jpe?g|webp|avif|ico|woff2?|gif)$/i.test(f) || f === 'package-lock.json' || f.startsWith('qa/')) continue; // qa/ holds the patterns themselves
    let t; try { t = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) hits.push(`${f}: private key`);
    if (/AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{20,}/.test(t)) hits.push(`${f}: token`);
    if (/SESSION_SECRET\s*=\s*(?!change-me|\s*$|\$)[^\s]{16,}/.test(t)) hits.push(`${f}: SESSION_SECRET value`);
    if (/SMTP_PASS\s*=\s*\S+/.test(t) && !/SMTP_PASS=\s*$/m.test(t)) hits.push(`${f}: SMTP_PASS value`);
    if (/\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}/.test(t) && !/^docs\/dump\.sql$/.test(f)) hits.push(`${f}: bcrypt hash`);
  }
  assert.deepEqual(hits, []);
});

test('C8.5 git history never contained .env / a database / an outbox mail / uploads', () => {
  const names = git('log', '--all', '--name-only', '--pretty=format:').split('\n').filter(Boolean);
  const bad = [...new Set(names.filter((f) => /(^|\/)\.env$/.test(f) || /\.(db|db-wal|eml|sqlite)$/i.test(f) || /^data\//.test(f) || /^uploads\//.test(f)))];
  assert.deepEqual(bad, []);
});

test('C8.6 docs/dump.sql: the only bcrypt hash is the documented demo admin (admin@example.com), flagged "change it"', () => {
  const t = fs.readFileSync(path.join(ROOT, 'docs/dump.sql'), 'utf8');
  const hashes = t.match(/\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}/g) || [];
  assert.ok(hashes.length <= 1, `${hashes.length} hashes in the dump`);
  assert.ok(!/qa-admin/.test(t));
  assert.match(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'), /change it after loading/i);
});
