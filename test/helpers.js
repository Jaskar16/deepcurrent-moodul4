// Shared bits for the integration tests (node --test): a throwaway database + uploads folder,
// the app on a random port, a tiny cookie-keeping HTTP client and named checks.
// Every test() builds its own app, so one failing or crashing test never stops the others.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { migrate } from '../scripts/migrate.js';
import { seedExpeditions, seedAdmin } from '../scripts/seed.js';
import { createMailer } from '../src/lib/mailer.js';

export const MAIL_TO = 'admin-inbox@test.example';

export const ADMIN = { email: 'smoke@example.com', password: 'smoke-test-password-1' };

export function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dc-test-'));
}

export function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (e) {
    console.warn(`(could not remove temp folder ${dir}: ${e.code})`);
  }
}

// Starts the app on a migrated + seeded DB. Pass `dir` to reuse a folder (restart test);
// otherwise a new temp folder is made. Registers cleanup on the test context `t`.
// Mail goes to a file outbox inside the test folder (<dir>/outbox); pass `mailer` to replace it.
export async function startTestApp(t, { dir, keepDir = false, sessionSecret = 'test-secret-0123456789', seed = true, mailer, contactLimit } = {}) {
  const ownDir = !dir;
  dir ??= tempDir();
  const db = openDb(path.join(dir, 'test.db'));
  if (seed) {
    migrate(db);
    seedExpeditions(db);
    seedAdmin(db, ADMIN.email, ADMIN.password);
  }
  const outboxDir = path.join(dir, 'outbox');
  mailer ??= createMailer({ outboxDir, to: MAIL_TO, from: 'DeepCurrent test <noreply@test.example>' });
  const app = createApp({ db, sessionSecret, uploadsDir: path.join(dir, 'uploads'), mailer, contactLimit });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    app.locals.sessionStore?.close?.();
    db.close();
    if (ownDir && !keepDir) removeDir(dir);
  };
  t.after(stop);
  return { db, base, dir, outboxDir, stop };
}

export function client(base) {
  let cookie = '';
  async function req(p, { method = 'GET', form, multipart, baseUrl = base } = {}) {
    const headers = cookie ? { cookie } : {};
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    } else if (multipart) {
      body = multipart; // FormData: fetch sets the boundary header itself
    }
    const res = await fetch(baseUrl + p, { method, redirect: 'manual', headers, body });
    const set = res.headers.getSetCookie();
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, location: res.headers.get('location'), body: await res.text(), setCookie: set };
  }
  return {
    req,
    get cookie() {
      return cookie;
    },
  };
}

export const tokenOf = (html) => html.match(/name="_csrf" value="([^"]+)"/)?.[1];

// One named check = one subtest, so the report lists every check by name (PASS/FAIL).
// A failing check marks itself and its scenario red; the next checks still run.
export async function check(t, name, ok, detail) {
  await t.test(name, () => assert.ok(ok, detail));
}

export async function login(c, who = ADMIN) {
  let r = await c.req('/admin/login');
  r = await c.req('/admin/login', { method: 'POST', form: { _csrf: tokenOf(r.body), ...who } });
  assert.equal(r.status, 303, `login failed: ${r.status}`);
  r = await c.req('/admin');
  return tokenOf(r.body);
}
