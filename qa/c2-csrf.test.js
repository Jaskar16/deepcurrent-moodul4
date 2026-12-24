// Criterion 2: CSRF. Every state-changing route refuses a missing or foreign token with 403; GET never changes state.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, validContact, validReg, validDon, validExpedition } from './lib.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const snapshot = () => {
  const db = app.db();
  const out = {};
  for (const t of ['expeditions', 'expedition_images', 'contact_messages', 'registrations', 'donations', 'admins']) {
    out[t] = db.prepare(`SELECT * FROM ${t}`).all();
  }
  out.sessions = db.prepare('SELECT COUNT(*) n FROM sessions').get().n > 0;
  db.close();
  return JSON.stringify(out);
};

const firstSlug = () => { const db = app.db(); const s = db.prepare('SELECT slug FROM expeditions ORDER BY id LIMIT 1').get().slug; db.close(); return s; };

async function adminWithForeignToken(ip) {
  const admin = app.client({ ip });
  await admin.login();
  const other = app.client({ ip: ip + '9' });
  const foreign = await other.token('/kontakt/'); // a genuine token, but of another session
  return { admin, foreign };
}

const ADMIN_POSTS = [
  ['create expedition', '/admin/expeditions'],
  ['edit expedition', '/admin/expeditions/1'],
  ['delete expedition', '/admin/expeditions/6/delete'],
  ['image alt', '/admin/expeditions/1/images/1/alt'],
  ['image move', '/admin/expeditions/1/images/1/move'],
  ['image delete', '/admin/expeditions/1/images/1/delete'],
];

for (const mode of ['missing', 'foreign', 'garbage', 'empty']) {
  test(`C2.1 [${mode} token] every admin POST → 403 and no row changes`, async () => {
    const { admin, foreign } = await adminWithForeignToken(`10.2.${mode.length}.1`);
    const before = snapshot();
    for (const [label, url] of ADMIN_POSTS) {
      const tok = mode === 'missing' ? {} : { _csrf: mode === 'foreign' ? foreign : mode === 'garbage' ? 'x'.repeat(40) : '' };
      const r = await admin.post(url, { ...tok, ...validExpedition({ name: 'CSRF-HACK' }), alt: 'hacked alt text long enough', direction: 'up' });
      assert.equal(r.status, 403, `${label} (${url}) → ${r.status}`);
    }
    assert.equal(snapshot(), before);
  });
}

test('C2.2 logout and login POSTs need a token (403 without), the logged-in session survives a forged logout', async () => {
  const admin = app.client({ ip: '10.2.9.1' });
  await admin.login();
  const r = await admin.post('/admin/logout', {});
  assert.equal(r.status, 403);
  assert.equal((await admin.get('/admin')).status, 200, 'still logged in after the forged logout');
  const anon = app.client({ ip: '10.2.9.2' });
  const l = await anon.post('/admin/login', { email: 'qa-admin@example.test', password: 'QaTest-Pass-9271' });
  assert.equal(l.status, 403, 'login CSRF: no token → 403');
  assert.equal((await anon.get('/admin')).status, 303);
});

test('C2.3 x-csrf-token header: a wrong header token is refused, a valid one is accepted (good state)', async () => {
  const admin = app.client({ ip: '10.2.9.3' });
  await admin.login();
  const bad = await admin.req('POST', '/admin/expeditions/6/images/9999/move', { headers: { 'x-csrf-token': 'nope', 'content-type': 'application/x-www-form-urlencoded' }, body: 'direction=up' });
  assert.equal(bad.status, 403);
  const tok = await admin.token('/admin/expeditions/new');
  const good = await admin.req('POST', '/admin/expeditions/6/images/9999/move', { headers: { 'x-csrf-token': tok, 'content-type': 'application/x-www-form-urlencoded' }, body: 'direction=up' });
  assert.equal(good.status, 303);
});

test('C2.4 multipart image upload: missing / foreign / no token → 403, nothing saved', async () => {
  const { admin, foreign } = await adminWithForeignToken('10.2.9.4');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const before = snapshot();
  for (const token of [null, foreign, 'bad']) {
    const fd = new FormData();
    if (token !== null) fd.append('_csrf', token);
    fd.append('alt_1', 'A valid alt text for upload');
    fd.append('image_1', new Blob([png], { type: 'image/png' }), 'p.png');
    const r = await admin.req('POST', '/admin/expeditions/1/images', { body: fd });
    assert.equal(r.status, 403, `token=${token ? token.slice(0, 6) : 'none'} → ${r.status}`);
  }
  assert.equal(snapshot(), before);
});

test('C2.5 multipart POST to any OTHER admin route without token is 403 (the multipart exemption is path-specific)', async () => {
  const admin = app.client({ ip: '10.2.9.5' });
  await admin.login();
  for (const url of ['/admin/expeditions', '/admin/expeditions/1', '/admin/expeditions/1/images/1/delete', '/admin/expeditions/1/images/', '/admin/expeditions/1/images/../delete', '/admin/expeditions/01/images', '/admin/expeditions/1/images?x=1']) {
    const fd = new FormData(); fd.append('name', 'x');
    const r = await admin.req('POST', url, { body: fd });
    if (url === '/admin/expeditions/1/images?x=1') assert.equal(r.status, 403, url + ' (exempt path with a query string must still check the token)');
    else assert.ok([403, 404].includes(r.status), `${url} → ${r.status}`);
  }
});

test('C2.6 public forms: contact, registration, donation refuse a missing/foreign token (403) and store nothing', async () => {
  const c = app.client({ ip: '10.2.9.6' });
  const other = app.client({ ip: '10.2.9.7' });
  const foreign = await other.token('/kontakt/');
  await c.get('/kontakt/'); // has a session of its own
  const slug = firstSlug();
  const before = snapshot();
  const cases = [
    ['/kontakt/', validContact()],
    ['/registreerimine/ekspeditsioon', validReg(slug)],
    ['/registreerimine/annetus', validDon()],
  ];
  for (const [url, fields] of cases) {
    for (const tok of [undefined, foreign, 'junk']) {
      const r = await c.post(url, tok === undefined ? fields : { _csrf: tok, ...fields });
      assert.equal(r.status, 403, `${url} token=${tok?.slice(0, 5)} → ${r.status}`);
      assert.match(r.text, /Vorm aegus[\s\S]*Lehe seanss aegus ja vormi ei saadetud\./);
    }
  }
  assert.equal(snapshot(), before);
});

test('C2.7 public forms with NO session at all (cookie-less bot) → 403', async () => {
  const c = app.client({ ip: '10.2.9.8' });
  for (const [url, f] of [['/kontakt/', validContact()], ['/registreerimine/ekspeditsioon', validReg(firstSlug())], ['/registreerimine/annetus', validDon()]]) {
    const r = await c.post(url, { _csrf: 'whatever', ...f });
    assert.equal(r.status, 403, url);
  }
});

test('C2.8 good state: with a valid token the three public forms are accepted (303)', async () => {
  const c = app.client({ ip: '10.2.9.9' });
  assert.equal((await c.submit('/kontakt/', '/kontakt/', validContact())).status, 303);
  assert.equal((await c.submit('/registreerimine/', '/registreerimine/ekspeditsioon', validReg(firstSlug()))).status, 303);
  assert.equal((await c.submit('/registreerimine/', '/registreerimine/annetus', validDon())).status, 303);
});

test('C2.9 token is not reusable across sessions and a token fetched before login does not survive the session regeneration', async () => {
  const c = app.client({ ip: '10.2.8.1' });
  const pre = await c.token('/admin/login');
  await c.post('/admin/login', { _csrf: pre, email: 'qa-admin@example.test', password: 'QaTest-Pass-9271' });
  const r = await c.post('/admin/expeditions/6/images/9999/move', { _csrf: pre, direction: 'up' });
  assert.equal(r.status, 403, 'pre-login token must not work in the new session');
});

test('C2.10 GET never changes state: crawl every admin/public GET (incl. delete confirm, ?confirm=1, logout) while logged in', async () => {
  const admin = app.client({ ip: '10.2.8.2' });
  await admin.login();
  const before = snapshot();
  const urls = ['/admin', '/admin/expeditions/new', '/admin/expeditions/1/edit', '/admin/expeditions/6/delete', '/admin/expeditions/6/delete?confirm=1&_csrf=x',
    '/admin/logout', '/admin/expeditions/1/images/1/delete', '/admin/expeditions/1/images/1/move?direction=up', '/admin/messages', '/admin/registrations', '/admin/donations',
    '/', '/ekspeditsioonid/', '/ekspeditsioonid/?q=x', '/kontakt/', '/registreerimine/', '/registreerimine/ekspeditsioon', '/registreerimine/annetus', '/healthz'];
  for (const u of urls) await admin.get(u);
  assert.equal(snapshot(), before, 'database rows unchanged by GETs');
  assert.equal((await admin.get('/admin')).status, 200, 'GET /admin/logout must not log out');
  const g = await admin.get('/admin/expeditions/6/delete');
  assert.equal(g.status, 200);
  assert.match(g.text, /Jah, kustuta/, 'delete is a confirm page, not an action');
});
