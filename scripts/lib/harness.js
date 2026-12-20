// Shared bits for the smoke checks: a throwaway database, an app on a random port,
// a tiny cookie-keeping HTTP client and PASS/FAIL printing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../../src/db.js';
import { createApp } from '../../src/app.js';
import { migrate } from '../migrate.js';
import { seedExpeditions, seedAdmin } from '../seed.js';

export const ADMIN = { email: 'smoke@example.com', password: 'smoke-test-password-1' };

// A fresh migrated + seeded DB in a temp folder, so checks never touch data/deepcurrent.db.
export async function startTestApp(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-smoke-'));
  const db = openDb(path.join(dir, 'test.db'));
  migrate(db);
  seedExpeditions(db);
  seedAdmin(db, ADMIN.email, ADMIN.password);
  const app = createApp({ db, sessionSecret: 'smoke-secret-' + Date.now(), uploadsDir: path.join(dir, 'uploads'), ...extra });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const stop = () => {
    server.close();
    db.close();
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (e) {
      console.warn(`(could not remove temp folder ${dir}: ${e.code})`);
    }
  };
  return { db, base, dir, stop };
}

export function client(base) {
  let cookie = '';
  async function req(p, { method = 'GET', form, multipart } = {}) {
    const headers = cookie ? { cookie } : {};
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    } else if (multipart) {
      body = multipart; // FormData: fetch sets the boundary header itself
    }
    const res = await fetch(base + p, { method, redirect: 'manual', headers, body });
    const set = res.headers.getSetCookie();
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, location: res.headers.get('location'), body: await res.text() };
  }
  return { req };
}

export const tokenOf = (html) => html.match(/name="_csrf" value="([^"]+)"/)?.[1];

let failed = 0;
export function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
  if (!ok) failed++;
}
export function finish() {
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
}

export async function login(c) {
  let r = await c.req('/admin/login');
  r = await c.req('/admin/login', { method: 'POST', form: { _csrf: tokenOf(r.body), ...ADMIN } });
  if (r.status !== 303) throw new Error(`login failed: ${r.status}`);
  r = await c.req('/admin');
  return tokenOf(r.body);
}
