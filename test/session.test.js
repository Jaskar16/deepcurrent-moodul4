// Sessions live in SQLite: an admin stays logged in across an app restart; expired sessions are dropped.
import { test } from 'node:test';
import { SqliteSessionStore } from '../src/lib/session-store.js';
import { ADMIN, startTestApp, client, tokenOf, check, login, tempDir, removeDir } from './helpers.js';

test('login survives an app restart (same DB file, same secret)', async (t) => {
  const dir = tempDir();
  let second;
  const first = await startTestApp(t, { dir });
  t.after(async () => {
    await first.stop();
    await second?.stop(); // close the DB before removing its folder (Windows locks open files)
    removeDir(dir);
  });
  const c = client(first.base);
  await login(c);
  const rows = first.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
  await check(t, 'Login writes a session row to SQLite', rows === 1, `${rows} rows`);
  await first.stop(); // server closed, DB closed: like stopping npm start

  second = await startTestApp(t, { dir, seed: false });
  let r = await c.req('/admin', { baseUrl: second.base });
  await check(t, 'After restart /admin still opens with the old cookie', r.status === 200 && r.body.includes(ADMIN.email), `${r.status} -> ${r.location ?? 'page'}`);

  const token = tokenOf(r.body);
  r = await c.req('/admin/logout', { method: 'POST', form: { _csrf: token }, baseUrl: second.base });
  const left = second.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
  await check(t, 'Logout after restart deletes the session row', r.status === 303 && left === 0, `${r.status}, ${left} rows`);
});

test('an expired session is not accepted and is pruned', async (t) => {
  const s = await startTestApp(t);
  const c = client(s.base);
  await login(c);
  s.db.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() - 1000);
  const r = await c.req('/admin');
  await check(t, 'Expired session -> /admin redirects to login', r.status === 303 && r.location === '/admin/login', `${r.status} -> ${r.location}`);
  const store = new SqliteSessionStore(s.db, { pruneEvery: 0 }); // constructor prunes expired rows
  const left = s.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
  store.close();
  await check(t, 'Pruning deletes the expired row', left === 0, `${left} rows left`);
});

// Codex review M4 (high): a request still running at logout used to save its session after the logout
// and so recreate the row; the old cookie then worked again. destroy() is now final for that id.
test('a destroyed session id can not be recreated by a late set()', async (t) => {
  const s = await startTestApp(t);
  const c = client(s.base);
  const token = await login(c);
  const oldCookie = c.cookie; // dc.sid of the logged-in session
  const row = s.db.prepare('SELECT sid, sess FROM sessions').get();
  let r = await c.req('/admin/logout', { method: 'POST', form: { _csrf: token } });
  const afterLogout = s.db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n;
  await check(t, 'Logout deletes the session row', r.status === 303 && afterLogout === 0, `${r.status}, ${afterLogout} rows`);

  const store = new SqliteSessionStore(s.db, { pruneEvery: 0 });
  t.after(() => store.close());
  // The late save of a request that started before the logout: same id, still logged-in data.
  const err = await new Promise((done) => store.set(row.sid, JSON.parse(row.sess), done));
  const left = s.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE sid = ?').get(row.sid).n;
  await check(t, 'set() after destroy writes no row (and no error)', !err && left === 0, `${err ?? 'no error'}, ${left} rows`);
  const revoked = s.db.prepare('SELECT COUNT(*) AS n FROM revoked_sessions WHERE sid = ?').get(row.sid).n;
  await check(t, 'The destroyed id is kept in revoked_sessions', revoked === 1, `${revoked} rows`);

  r = await fetch(`${s.base}/admin`, { redirect: 'manual', headers: { cookie: oldCookie } });
  await check(t, 'The old cookie is still refused (303 to login)', r.status === 303 && r.headers.get('location') === '/admin/login',
    `${r.status} -> ${r.headers.get('location')}`);

  // A new id still saves, and a revoked id is pruned once its 2 hours are over.
  await new Promise((done) => store.set('fresh-id', { cookie: {} }, done));
  const fresh = s.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE sid = ?').get('fresh-id').n;
  await check(t, 'set() for a new id still writes the row', fresh === 1, `${fresh} rows`);
  s.db.prepare('UPDATE revoked_sessions SET expires_at = ?').run(Date.now() - 1000);
  store.prune();
  const pruned = s.db.prepare('SELECT COUNT(*) AS n FROM revoked_sessions').get().n;
  await check(t, 'Expired revoked ids are pruned', pruned === 0, `${pruned} left`);
});
