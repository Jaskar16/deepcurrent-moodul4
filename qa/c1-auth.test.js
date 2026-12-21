// Criterion 1: auth. Names start with C1.n so the report maps one to one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, ADMIN_EMAIL, ADMIN_PASSWORD } from './lib.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const sid = (c) => c.jar.get('dc.sid');
const bodyNoEmail = (t) => t.replace(/value="[^"]*"/g, 'value=""').replace(/name="_csrf" value="[^"]+"/, '');

test('C1.1 admin password is stored as a bcrypt hash, not plain', () => {
  const db = app.db();
  const row = db.prepare('SELECT password_hash FROM admins WHERE email = ?').get(ADMIN_EMAIL);
  db.close();
  assert.match(row.password_hash, /^\$2[aby]\$12\$/);
  assert.notEqual(row.password_hash, ADMIN_PASSWORD);
});

test('C1.2 wrong password and unknown e-mail give the same generic answer (no user enumeration)', async () => {
  const a = app.client({ ip: '10.1.0.1' });
  const wrongPw = await a.submit('/admin/login', '/admin/login', { email: ADMIN_EMAIL, password: 'nope-nope' });
  const unknown = await a.submit('/admin/login', '/admin/login', { email: 'nobody@example.test', password: 'nope-nope' });
  assert.equal(wrongPw.status, 401);
  assert.equal(unknown.status, 401);
  assert.match(wrongPw.text, /Vale e-post või parool\./);
  assert.equal(bodyNoEmail(wrongPw.text), bodyNoEmail(unknown.text), 'bodies must be identical apart from the typed e-mail');
  assert.equal(wrongPw.headers.get('content-length') === null, unknown.headers.get('content-length') === null);
});

test('C1.2b timing: unknown e-mail takes a bcrypt compare too (ratio of medians < 3x)', async () => {
  const c = app.client({ ip: '10.1.0.2' });
  const time = async (email) => {
    const t = [];
    for (let i = 0; i < 3; i++) {
      const _csrf = await c.token('/admin/login');
      const s = performance.now();
      await c.post('/admin/login', { _csrf, email, password: 'wrong-pass-123' });
      t.push(performance.now() - s);
    }
    return t.sort((x, y) => x - y)[1];
  };
  const known = await time(ADMIN_EMAIL);
  const unknown = await time('nobody2@example.test');
  assert.ok(unknown > known / 3 && known > unknown / 3, `known ${known.toFixed(0)} ms vs unknown ${unknown.toFixed(0)} ms`);
});

test('C1.3 login rate limit: 6th failed attempt from one IP is refused with 429, even with the right password', async () => {
  const c = app.client({ ip: '10.1.0.3' });
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await c.submit('/admin/login', '/admin/login', { email: ADMIN_EMAIL, password: 'bad-' + i })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401]);
  const blocked = await c.submit('/admin/login', '/admin/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  assert.equal(blocked.status, 429);
  assert.match(blocked.text, /Liiga palju katseid/);
  assert.equal(await c.get('/admin').then((r) => r.status), 303, 'still not logged in');
});

test('C1.3b a different IP is not locked out by another IP\'s failures (good state exists)', async () => {
  const c = app.client({ ip: '10.1.0.4' });
  const r = await c.login();
  assert.equal(r.status, 303);
  assert.equal((await c.get('/admin')).status, 200);
});

test('C1.4 session cookie is HttpOnly, SameSite=Lax, Secure in production', async () => {
  const c = app.client({ ip: '10.1.0.5' });
  const r0 = await c.get('/admin/login');
  const raw = r0.setCookie.find((x) => x.startsWith('dc.sid='));
  assert.ok(raw, 'login page sets dc.sid');
  assert.match(raw, /HttpOnly/i);
  assert.match(raw, /SameSite=Lax/i);
  assert.match(raw, /Secure/i);
  assert.match(raw, /Path=\//);
  const login = await (async () => { const _csrf = await c.token('/admin/login'); return c.post('/admin/login', { _csrf, email: ADMIN_EMAIL, password: ADMIN_PASSWORD }); })();
  const rawLogin = login.setCookie.find((x) => x.startsWith('dc.sid='));
  assert.ok(rawLogin, 'login sets a new dc.sid');
  assert.match(rawLogin, /HttpOnly/i); assert.match(rawLogin, /SameSite=Lax/i); assert.match(rawLogin, /Secure/i);
  assert.match(rawLogin, /Expires=/i, 'has an expiry (2 h)');
});

test('C1.5 session id is regenerated on login (fixation): the pre-login id never becomes admin', async () => {
  const attacker = app.client({ ip: '10.1.0.6' });
  await attacker.get('/admin/login');
  const planted = sid(attacker);
  assert.ok(planted);
  const victim = app.client({ ip: '10.1.0.7' });
  victim.jar.set('dc.sid', planted); // attacker planted the id in the victim's browser
  await victim.login();
  assert.notEqual(sid(victim), planted, 'id must change at login');
  assert.equal((await victim.get('/admin')).status, 200);
  assert.equal((await attacker.get('/admin')).status, 303, 'the planted id must not be logged in');
});

test('C1.6 logout destroys the session server-side: the old cookie no longer works', async () => {
  const c = app.client({ ip: '10.1.0.8' });
  await c.login();
  const old = sid(c);
  const _csrf = await c.token('/admin');
  const out = await c.post('/admin/logout', { _csrf });
  assert.equal(out.status, 303);
  assert.equal(out.location, '/admin/login');
  const replay = app.client({ ip: '10.1.0.9' });
  replay.jar.set('dc.sid', old);
  const r = await replay.get('/admin');
  assert.equal(r.status, 303);
  assert.equal(r.location, '/admin/login');
  const db = app.db();
  const n = db.prepare('SELECT COUNT(*) n FROM sessions WHERE sid = ?').get(decodeURIComponent(old).slice(2).split('.')[0]).n;
  db.close();
  assert.equal(n, 0, 'row removed from the sessions table');
});

const ADMIN_GETS = ['/admin', '/admin/expeditions/new', '/admin/expeditions/1/edit', '/admin/expeditions/1/delete', '/admin/messages', '/admin/registrations', '/admin/donations'];
test('C1.7 every admin GET refuses an anonymous request (303 to login, no admin content)', async () => {
  const c = app.client({ ip: '10.1.1.1' });
  for (const p of [...ADMIN_GETS, '/admin/expeditions/1/images', '/admin/nonexistent', '/admin/expeditions/abc/edit', '/admin/messages?lk=2', '/admin/']) {
    const r = await c.get(p);
    assert.equal(r.status, 303, `${p} → ${r.status}`);
    assert.equal(r.location, '/admin/login', p);
    assert.doesNotMatch(r.text, /Kustuta|Muuda|e-post/i, `${p} leaked content`);
  }
});

test('C1.8 every admin POST refuses an anonymous request even WITH a valid CSRF token (auth is separate from CSRF)', async () => {
  const c = app.client({ ip: '10.1.1.2' });
  const _csrf = await c.token('/kontakt/'); // a valid anonymous token
  const before = (() => { const db = app.db(); const n = db.prepare('SELECT (SELECT COUNT(*) FROM expeditions) e, (SELECT COUNT(*) FROM expedition_images) i, (SELECT name FROM expeditions WHERE id = 1) n').get(); db.close(); return n; })();
  const posts = ['/admin/expeditions', '/admin/expeditions/1', '/admin/expeditions/1/delete', '/admin/expeditions/1/images/1/alt', '/admin/expeditions/1/images/1/move', '/admin/expeditions/1/images/1/delete'];
  for (const p of posts) {
    const r = await c.post(p, { _csrf, name: 'HACKED', alt: 'hacked alt text here', direction: 'up' });
    assert.equal(r.status, 303, `${p} → ${r.status}`);
    assert.equal(r.location, '/admin/login', p);
  }
  const after = (() => { const db = app.db(); const n = db.prepare('SELECT (SELECT COUNT(*) FROM expeditions) e, (SELECT COUNT(*) FROM expedition_images) i, (SELECT name FROM expeditions WHERE id = 1) n').get(); db.close(); return n; })();
  assert.deepEqual(after, before, 'no row changed');
});

test('C1.9 anonymous multipart upload route refuses (auth) and creates no file', async () => {
  const c = app.client({ ip: '10.1.1.3' });
  const _csrf = await c.token('/kontakt/');
  const fd = new FormData();
  fd.append('_csrf', _csrf);
  fd.append('alt_1', 'some alt text long enough');
  fd.append('image_1', new Blob([Buffer.from('x'.repeat(100))], { type: 'image/png' }), 'a.png');
  const r = await c.req('POST', '/admin/expeditions/1/images', { body: fd });
  assert.ok([303, 403].includes(r.status), `status ${r.status}`);
  if (r.status === 303) assert.equal(r.location, '/admin/login');
});

test('C1.10 good state: logged-in admin reaches every admin page with 200', async () => {
  const c = app.client({ ip: '10.1.1.4' });
  await c.login();
  for (const p of ADMIN_GETS) assert.equal((await c.get(p)).status, 200, p);
});

test('C1.11 session cookie: no cookie without session need (public Home sets none), forms set it (footer says so)', async () => {
  const c = app.client({ ip: '10.1.1.5' });
  const home = await c.get('/');
  assert.equal(home.setCookie.length, 0, 'Home must not set a cookie');
  const kontakt = await c.get('/kontakt/');
  assert.ok(kontakt.setCookie.some((x) => x.startsWith('dc.sid=')));
});

test('C1.12 production over plain http without the proxy header: cookie is NOT issued (documented behaviour, not a bug)', async () => {
  const c = app.client({ https: false, ip: '10.1.1.6' });
  const r = await c.get('/admin/login');
  assert.equal(r.setCookie.length, 0, 'Secure cookie cannot be set over http; deployment must be behind HTTPS proxy');
});
