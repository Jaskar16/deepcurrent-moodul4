// Criterion 7: error pages, body limits, no secrets or fingerprints in responses/headers.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { startApp, ADMIN_PASSWORD, validContact } from './lib.js';

let app, admin;
before(async () => { app = await startApp(); admin = app.client({ ip: '10.7.0.1' }); await admin.login(); });
after(async () => { await app.stop(); });

const LEAK = /SQLITE_|SqliteError|syntax error|no such (table|column)|\bat [^\n<]*:\d+:\d+\)?|node_modules[\\/]|ReferenceError|TypeError|\bError: |C:\\Users|\/home\/|ENOENT|EACCES/;
const noMatch = (text, re, msg) => { const m = re.exec(text); assert.ok(!m, `${msg}: matched ${JSON.stringify(m && m[0]).slice(0, 80)}`); };

function raw(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: app.port, path, method, headers: { 'x-forwarded-proto': 'https', ...headers } }, (res) => {
      const ch = []; res.on('data', (c) => ch.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(ch).toString('utf8') }));
    });
    req.on('error', reject); if (body) req.write(body); req.end();
  });
}

test('C7.1 404: unknown public path, unknown/unpublished slug, static-looking path → status 404 with the site 404 page; admin 404 is plain', async () => {
  const c = app.client({ ip: '10.7.0.2' });
  for (const p of ['/nope', '/ekspeditsioonid/does-not-exist/', '/ekspeditsioonid/x/y/z/', '/kontakt/extra', '/images/missing.webp', '/uploads/expeditions/missing-800.webp', '/a/b/c/d']) {
    const r = await c.get(p);
    assert.equal(r.status, 404, p);
    assert.match(r.text, /<html/);
    noMatch(r.text, LEAK, p);
  }
  assert.match((await c.get('/nope')).text, /Selle lehe sügavusele me ei ulatu/, 'good state: the M3 404 page');
  const a = await admin.get('/admin/does-not-exist');
  assert.equal(a.status, 404);
  const a2 = await admin.get('/admin/expeditions/999999/edit');
  assert.equal(a2.status, 404);
  assert.equal((await raw('/nope', { method: 'HEAD' })).status, 404);
});

test('C7.2 413: form bodies over 100 kb get the Estonian 413 page on all public forms and the login (no stack), and nothing is stored', async () => {
  const big = 'x'.repeat(150 * 1024);
  const c = app.client({ ip: '10.7.0.3' });
  const tok = await c.token('/kontakt/');
  for (const url of ['/kontakt/', '/registreerimine/ekspeditsioon', '/registreerimine/annetus', '/admin/login']) {
    const r = await c.post(url, { _csrf: tok, sonum: big });
    assert.equal(r.status, 413, url);
    assert.match(r.text, /liiga suured/);
    noMatch(r.text, LEAK, url);
  }
  const r2 = await admin.post('/admin/expeditions', { _csrf: await admin.token('/admin/expeditions/new'), description: big });
  assert.equal(r2.status, 413);
  const db = app.db(); const n = db.prepare('SELECT COUNT(*) n FROM contact_messages').get().n; db.close();
  assert.equal(n, 0);
  // exactly at / under the limit still works (good state)
  const ok = await c.submit('/kontakt/', '/kontakt/', validContact({ sonum: 'y'.repeat(1900) }));
  assert.equal(ok.status, 303);
});

test('C7.3 413 via Content-Length header alone and via chunked transfer', async () => {
  const r = await raw('/kontakt/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(200 * 1024) }, body: 'a=' + 'b'.repeat(200 * 1024 - 2) });
  assert.equal(r.status, 413);
  const chunked = await raw('/kontakt/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'transfer-encoding': 'chunked' }, body: 'a=' + 'b'.repeat(200 * 1024) });
  assert.equal(chunked.status, 413);
});

test('C7.4 malformed requests do not crash or leak: bad percent-encoding, 5000 form params, JSON body, unknown content-type, huge cookie', async () => {
  for (const p of ['/%E0%A4%A', '/%', '/admin/%zz', '/?q=%E0%A4%A']) {
    const r = await raw(p);
    assert.ok([200, 303, 400, 404].includes(r.status), `${p} → ${r.status}`);
    noMatch(r.text, LEAK, p);
  }
  for (const ct of ['application/json', 'text/plain', 'application/xml', 'multipart/form-data; boundary=', 'multipart/form-data']) {
    const r = await raw('/kontakt/', { method: 'POST', headers: { 'content-type': ct }, body: '{"a":1}' });
    assert.ok(r.status >= 400 && r.status < 500, `${ct} → ${r.status}`);
    noMatch(r.text, LEAK, ct);
  }
  const r3 = await raw('/', { headers: { cookie: 'dc.sid=' + 'A'.repeat(7000) } });
  assert.ok(r3.status < 500, `huge cookie → ${r3.status}`);
  const r4 = await raw('/kontakt/', { headers: { cookie: 'dc.sid=s%3Abroken.signature; x=%E0%A4%A' } });
  assert.ok(r4.status < 500, `broken cookie → ${r4.status}`);
  assert.equal((await raw('/healthz')).status, 200, 'server still alive');
});

test('C7.4b BUG-02 regression: a malformed percent-encoded slug is a client error (400/404), not a 500', async () => {
  for (const p of ['/ekspeditsioonid/%E0%A4%A/', '/ekspeditsioonid/%ff/']) {
    const r = await raw(p);
    assert.ok([400, 404].includes(r.status), `${p} → ${r.status} (router URIError reaches the 500 handler)`);
  }
});

test('C7.4c BUG-04 regression: more than 1000 form parameters is a client error (413/400), not a 500', async () => {
  const many = Array.from({ length: 5000 }, (_, i) => `p${i}=1`).join('&');
  const r1 = await raw('/kontakt/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: many });
  assert.ok([400, 403, 413].includes(r1.status), `many params → ${r1.status} (PayloadTooLargeError: too many parameters reaches the 500 handler)`);
  noMatch(r1.text, LEAK, 'many params');
});

test('C7.5 headers on every kind of response: no X-Powered-By, helmet set present, no CORS, no Server version', async () => {
  const c = app.client({ ip: '10.7.0.4' });
  const paths = ['/', '/ekspeditsioonid/', '/kontakt/', '/registreerimine/', '/nope', '/healthz', '/admin/login', '/js/m4.js', '/favicon.svg', '/vendor/pico/pico.min.css', '/images/06-mascot-seahorse-240.webp'];
  for (const p of paths) {
    const r = await c.get(p, { headers: { origin: 'https://evil.example' } });
    const h = r.headers;
    assert.equal(h.get('x-powered-by'), null, `${p}: X-Powered-By`);
    assert.equal(h.get('server'), null, `${p}: Server`);
    assert.equal(h.get('access-control-allow-origin'), null, `${p}: CORS`);
    assert.equal(h.get('x-content-type-options'), 'nosniff', `${p}: nosniff`);
    assert.match(h.get('strict-transport-security') || '', /max-age=\d{7,}/, `${p}: HSTS`);
    assert.equal(h.get('referrer-policy'), 'no-referrer', `${p}: referrer`);
    assert.equal(h.get('x-frame-options'), 'SAMEORIGIN', `${p}: XFO`);
    assert.equal(h.get('cross-origin-opener-policy'), 'same-origin', `${p}: COOP`);
    assert.equal(h.get('cross-origin-resource-policy'), 'same-origin', `${p}: CORP`);
    assert.ok(h.get('content-security-policy'), `${p}: CSP`);
  }
});

test('C7.6 nothing secret in any response body: crawl public + admin pages for the session secret, admin password, bcrypt hashes, absolute paths, DB path', async () => {
  const secrets = [app.env.SESSION_SECRET, ADMIN_PASSWORD, app.env.DB_FILE, app.dir, 'C:\\Users', '$2a$', '$2b$', 'password_hash'];
  const c = app.client({ ip: '10.7.0.5' });
  const urls = ['/', '/ekspeditsioonid/', '/kontakt/', '/registreerimine/', '/nope', '/healthz', '/js/m4.js', '/site.webmanifest'];
  const db = app.db(); const slugs = db.prepare('SELECT slug FROM expeditions').all(); db.close();
  for (const s of slugs) urls.push(`/ekspeditsioonid/${s.slug}/`);
  const aurls = ['/admin', '/admin/messages', '/admin/registrations', '/admin/donations', '/admin/expeditions/new', '/admin/expeditions/1/edit', '/admin/expeditions/1/delete'];
  for (const [client, list] of [[c, urls], [admin, aurls]]) {
    for (const u of list) {
      const r = await client.get(u);
      for (const s of secrets) assert.ok(!r.text.includes(s), `${u} contains ${s.slice(0, 12)}…`);
      for (const [k, v] of r.headers) for (const s of secrets) assert.ok(!String(v).includes(s), `${u} header ${k} contains a secret`);
    }
  }
  const home = (await c.get('/')).text;
  assert.doesNotMatch(home, /<!--[\s\S]*?(TODO|password|secret|FIXME)[\s\S]*?-->/i, 'no revealing HTML comments');
});

test('C7.7 BUG-03 regression: admin pages carry Cache-Control that stops shared caches storing them (info if absent)', async () => {
  const r = await admin.get('/admin');
  const cc = r.headers.get('cache-control') || '';
  console.log('# admin Cache-Control:', JSON.stringify(cc));
  assert.match(cc, /no-store|private|no-cache/, 'admin page without Cache-Control: the logged-in dashboard may be kept by a shared cache or shown by the back button after logout');
});

test('C7.8 sessions: cookie value does not reveal admin id; unsigned/forged cookie is not accepted', async () => {
  const c = app.client({ ip: '10.7.0.6' });
  await c.login();
  const forged = app.client({ ip: '10.7.0.7' });
  const sid = decodeURIComponent(c.jar.get('dc.sid')).slice(2).split('.')[0];
  forged.jar.set('dc.sid', encodeURIComponent('s:' + sid + '.forgedsignatureforgedsignatureforgedsignature'));
  assert.equal((await forged.get('/admin')).status, 303, 'valid sid with a bad signature must not log in');
  forged.jar.set('dc.sid', sid); // unsigned
  assert.equal((await forged.get('/admin')).status, 303);
});

test('C7.9 a 500 (forced by breaking the database under the running app) shows the Estonian error page: no stack, no SQL, no paths; server stays up', async () => {
  const db = app.db(); db.exec('DROP TABLE expedition_images'); db.close();
  const c = app.client({ ip: '10.7.0.8' });
  const slug = (() => { const d = app.db(); const s = d.prepare('SELECT slug FROM expeditions LIMIT 1').get().slug; d.close(); return s; })();
  let saw500 = false;
  for (const p of [`/ekspeditsioonid/${slug}/`, '/', '/ekspeditsioonid/', '/admin/expeditions/1/edit']) {
    const r = p.startsWith('/admin') ? await admin.get(p) : await c.get(p);
    if (r.status === 500) {
      saw500 = true;
      assert.match(r.text, /Midagi läks valesti|Viga/, p);
      noMatch(r.text, LEAK, `500 body of ${p}`);
      assert.equal(r.headers.get('x-powered-by'), null);
      assert.ok(r.headers.get('content-security-policy'));
    } else noMatch(r.text, LEAK, `${p} (${r.status})`);
  }
  assert.ok(saw500, 'at least one page returned 500 after DROP TABLE');
  assert.equal((await c.get('/healthz')).status, 200, 'process alive after errors');
  assert.ok(app.log.join('').length > 0, 'server logged the error to stderr, not to the page');
});
