// Criterion 3: SQL injection, header injection, path traversal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { startApp, validContact, validReg, validDon, validExpedition, eml, sleep } from './lib.js';

let app;
before(async () => { app = await startApp(); });
after(async () => { await app.stop(); });

const LEAK = /SQLITE_|SqliteError|syntax error|no such (table|column)|\bat [^\n<]*:\d+:\d+\)?|node_modules[\\/]|ReferenceError|TypeError|\bError: /;
const noMatch = (text, re, msg) => { const m = re.exec(text); assert.ok(!m, `${msg}: matched ${JSON.stringify(m && m[0]).slice(0, 80)}`); };
const SQLI = [`' OR '1'='1`, `'; DROP TABLE expeditions; --`, `" OR ""="`, `1; DELETE FROM admins;--`, `' UNION SELECT password_hash,2,3,4,5 FROM admins--`, `%' OR 1=1 --`, "x'); INSERT INTO admins(email,password_hash) VALUES('evil@x.ee','x');--"];

const counts = () => {
  const db = app.db();
  const o = {};
  for (const t of ['expeditions', 'expedition_images', 'admins', 'contact_messages', 'registrations', 'donations', 'schema_migrations']) o[t] = db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
  o.adminHash = db.prepare('SELECT group_concat(email) e FROM admins').get().e;
  db.close();
  return o;
};
const tablesIntact = () => {
  const db = app.db();
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
  db.close();
  for (const t of ['expeditions', 'admins', 'contact_messages', 'registrations', 'donations', 'expedition_images']) assert.ok(names.includes(t), `table ${t} missing`);
};

function raw(pathname, { method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: app.port, path: pathname, method, headers: { 'x-forwarded-proto': 'https' } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8'), buf: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('C3.1 SQLi in every query param and slug: no error leak, no extra rows, tables intact', async () => {
  const before = counts();
  const c = app.client({ ip: '10.3.0.1' });
  await c.login();
  const paths = [];
  for (const p of SQLI) {
    const e = encodeURIComponent(p);
    paths.push(`/ekspeditsioonid/?q=${e}`, `/ekspeditsioonid/?kategooria=${e}&jarjesta=${e}&lk=${e}`, `/?x=${e}`,
      `/ekspeditsioonid/${e}/`, `/admin/messages?lk=${e}`, `/admin/registrations?lk=${e}`, `/admin/donations?lk=${e}`,
      `/admin/expeditions/${e}/edit`, `/admin/expeditions/${e}/delete`, `/kontakt/?ekspeditsioon=${e}`, `/registreerimine/?ekspeditsioon=${e}`);
  }
  for (const p of paths) {
    const r = await c.get(p);
    assert.ok(r.status < 500, `${p} → ${r.status}`);
    noMatch(r.text, LEAK, `leak at ${p}`);
  }
  assert.deepEqual(counts(), before);
  tablesIntact();
});

test('C3.2 SQLi payloads in every public form field are stored literally (parameterised) and break nothing', async () => {
  const c = app.client({ ip: '10.3.0.2' });
  const slug = (() => { const db = app.db(); const s = db.prepare('SELECT slug FROM expeditions ORDER BY id LIMIT 1').get().slug; db.close(); return s; })();
  { const db = app.db(); db.prepare('UPDATE expeditions SET seats_total = 500, seats_free = 500').run(); db.close(); }
  const before = counts();
  let i = 0;
  for (const p of SQLI) {
    i++;
    const ip = `10.3.1.${i}`;
    const cc = app.client({ ip });
    const r1 = await cc.submit('/kontakt/', '/kontakt/', validContact({ nimi: p, email: `a${i}@b.cc`, sonum: 'msg ' + p + ' long enough' }));
    assert.equal(r1.status, 303, 'contact ' + p);
    const r2 = await cc.submit('/registreerimine/', '/registreerimine/ekspeditsioon', validReg(slug, { nimi: p, email: `r${i}@b.cc`, markus: p }));
    assert.equal(r2.status, 303, 'register ' + p);
    const r3 = await cc.submit('/registreerimine/', '/registreerimine/annetus', validDon({ nimi: p, email: `d${i}@b.cc`, sonum: p }));
    assert.equal(r3.status, 303, 'donation ' + p);
  }
  const after = counts();
  assert.equal(after.contact_messages, before.contact_messages + SQLI.length);
  assert.equal(after.registrations, before.registrations + SQLI.length);
  assert.equal(after.donations, before.donations + SQLI.length);
  assert.equal(after.admins, before.admins);
  assert.equal(after.expeditions, before.expeditions);
  const db = app.db();
  const row = db.prepare('SELECT name, message FROM contact_messages WHERE email = ?').get('a2@b.cc');
  db.close();
  assert.equal(row.name, SQLI[1], 'stored byte for byte');
  tablesIntact();
  // malformed values in constrained fields: errors but no leak
  for (const [u, f] of [['/registreerimine/ekspeditsioon', validReg(SQLI[0])], ['/registreerimine/ekspeditsioon', validReg(slug, { osalejad: SQLI[1] })], ['/registreerimine/annetus', validDon({ summa: 'muu', muu_summa: SQLI[2] })], ['/kontakt/', validContact({ teema: SQLI[0] })], ['/kontakt/', validContact({ ekspeditsioon: SQLI[3], teema: 'ekspeditsioon' })]]) {
    const r = await c.submit('/registreerimine/', u, f);
    assert.ok([303, 409, 422].includes(r.status), `${u} → ${r.status}`);
    noMatch(r.text, LEAK, 'leak');
  }
  assert.equal(counts().admins, before.admins);
  assert.equal(counts().expeditions, before.expeditions);
  tablesIntact();
});

test('C3.3 SQLi in login fields and admin expedition form: no login bypass, no leak, stored literally', async () => {
  const c = app.client({ ip: '10.3.0.3' });
  for (const [email, password] of [[`admin@example.com' OR '1'='1`, `' OR '1'='1`], [`' OR 1=1 --@x.ee`, 'x'], ['qa-admin@example.test', `' OR '1'='1`]]) {
    const r = await c.submit('/admin/login', '/admin/login', { email, password });
    assert.ok([401, 422].includes(r.status), `status ${r.status}`);
    noMatch(r.text, LEAK, 'leak');
  }
  assert.equal((await c.get('/admin')).status, 303, 'no login bypass');
  const admin = app.client({ ip: '10.3.0.4' });
  await admin.login();
  const nm = `Evil'); DROP TABLE expeditions;--`;
  const r = await admin.submit('/admin/expeditions/new', '/admin/expeditions', validExpedition({ name: nm, location: SQLI[1], region: SQLI[0], coordinates: SQLI[4] }));
  assert.equal(r.status, 303, r.text.slice(0, 200));
  const db = app.db();
  const row = db.prepare('SELECT name, slug, location FROM expeditions WHERE name = ?').get(nm);
  db.close();
  assert.ok(row, 'stored literally');
  assert.match(row.slug, /^[a-z0-9-]+$/, 'slug is sanitised: ' + row.slug);
  tablesIntact();
});

test('C3.4 header injection: CR/LF in name or e-mail refused (422) in contact, registration, donation; nothing stored, nothing mailed', async () => {
  const slug = (() => { const db = app.db(); const s = db.prepare('SELECT slug FROM expeditions ORDER BY id LIMIT 1').get().slug; db.close(); return s; })();
  const evil = ['Eve\r\nBcc: victim@x.ee', 'Eve\nBcc: victim@x.ee', 'Eve\rBcc: victim@x.ee', 'Eve%0d%0aBcc: v@x.ee'.replace(/%0d%0a/i, '\r\n')];
  const evilMail = ['a@b.cc\r\nBcc: victim@x.ee', 'a@b.cc\nBcc: v@x.ee', 'a@b.cc\rCc: v@x.ee', 'a@b.cc,\r\nBcc:v@x.ee', 'a@b.cc\u2028Bcc: v@x.ee', 'a@b.cc\u0085Bcc: v@x.ee'];
  const before = counts();
  const mails0 = eml(app.outbox).length;
  let n = 0;
  const fire = async (url, make) => {
    const c = app.client({ ip: `10.3.2.${++n}` });
    const r = await c.submit(url === '/kontakt/' ? '/kontakt/' : '/registreerimine/', url, make());
    return r;
  };
  for (const v of evil) {
    for (const [url, make] of [['/kontakt/', () => validContact({ nimi: v })], ['/registreerimine/ekspeditsioon', () => validReg(slug, { nimi: v })], ['/registreerimine/annetus', () => validDon({ nimi: v })]]) {
      const r = await fire(url, make);
      assert.equal(r.status, 422, `${url} name=${JSON.stringify(v)} → ${r.status}`);
    }
  }
  for (const v of evilMail) {
    for (const [url, make] of [['/kontakt/', () => validContact({ email: v })], ['/registreerimine/ekspeditsioon', () => validReg(slug, { email: v })], ['/registreerimine/annetus', () => validDon({ email: v })]]) {
      const r = await fire(url, make);
      assert.equal(r.status, 422, `${url} email=${JSON.stringify(v)} → ${r.status}`);
    }
  }
  assert.deepEqual(counts(), before);
  assert.equal(eml(app.outbox).length, mails0, 'no mail built');
});

test('C3.5 header injection via other fields that reach mail headers: subject/topic/expedition/message text cannot add headers', async () => {
  const c = app.client({ ip: '10.3.3.1' });
  const r = await c.submit('/kontakt/', '/kontakt/', validContact({ nimi: 'Normal Name', teema: 'ekspeditsioon', ekspeditsioon: 'x\r\nBcc: v@x.ee', sonum: 'line1\r\nBcc: victim@x.ee\r\nSubject: hacked\r\nmore text here' }));
  assert.ok([303, 422].includes(r.status));
  await sleep(300);
  for (const m of eml(app.outbox)) {
    const head = m.split(/\r?\n\r?\n/)[0];
    assert.doesNotMatch(head, /^Bcc:/im, 'no Bcc header');
    assert.equal((head.match(/^Subject:/gim) || []).length, 1, 'one Subject header');
  }
});

test('C3.6 admin-entered expedition name with CR/LF cannot inject headers into registration mails', async () => {
  const admin = app.client({ ip: '10.3.3.2' });
  await admin.login();
  const nm = 'Hdr Test\r\nBcc: victim@x.ee';
  const r = await admin.submit('/admin/expeditions/new', '/admin/expeditions', validExpedition({ name: nm }));
  const db = app.db();
  const row = db.prepare('SELECT slug FROM expeditions WHERE name LIKE ?').get('Hdr Test%');
  db.close();
  if (!row) { assert.ok([422].includes(r.status), 'refused outright is fine'); return; }
  const c = app.client({ ip: '10.3.3.3' });
  await c.submit('/registreerimine/', '/registreerimine/ekspeditsioon', validReg(row.slug, { email: 'hdr@b.cc' }));
  await sleep(300);
  for (const m of eml(app.outbox)) {
    const head = m.split(/\r?\n\r?\n/)[0];
    assert.doesNotMatch(head, /^Bcc:/im, 'name with CR/LF must not become a Bcc header');
  }
});

const TRAVERSAL = [
  '/uploads/../.env', '/uploads/%2e%2e/.env', '/uploads/..%2f..%2f.env', '/uploads/expeditions/../../.env', '/uploads/expeditions/%2e%2e%2f%2e%2e%2f.env', '/uploads/..%5c..%5c.env',
  '/images/../../.env', '/images/..%2f..%2fpackage.json', '/images/%2e%2e/%2e%2e/package.json', '/vendor/pico/../../../../package.json', '/vendor/pico/%2e%2e/%2e%2e/%2e%2e/package.json',
  '/.env', '/package.json', '/package-lock.json', '/src/app.js', '/src/config.js', '/data/deepcurrent.db', '/data/outbox/', '/data/', '/migrations/001_create_admins.sql', '/scripts/seed.js',
  '/test/helpers.js', '/.git/config', '/.git/HEAD', '/node_modules/express/package.json', '/views/admin/login.hbs', '/seed/expeditions.json', '/docs/dump.sql', '/Dockerfile', '/README.md',
  '/assets/../../.env', '/js/..%2f..%2f.env', '/css/%2e%2e%2f%2e%2e%2f.env', '/%2e%2e/%2e%2e/.env', '/..%2f..%2f.env', '/uploads/expeditions/%00', '/uploads/%00.env', '/public/../.env',
  '/uploads/....//....//.env', '/uploads/.%2e/.%2e/.env', '/uploads/%252e%252e/%252e%252e/.env', '/uploads/expeditions/..;/..;/.env',
];
test('C3.7 path traversal / sensitive-file probes on static, upload and outbox paths → 404 (or 400), never file content', async () => {
  for (const p of TRAVERSAL) {
    const r = await raw(p);
    assert.ok([400, 404].includes(r.status), `${p} → ${r.status}`);
    noMatch(r.text, /SESSION_SECRET|ADMIN_PASSWORD|"name": "deepcurrent-backend"|SQLite format|import express/, `content leaked from ${p}`);
    noMatch(r.text, LEAK, `stack/info leaked at ${p}`);
  }
});

test('C3.8 outbox file is not reachable by guessable names, uploads dir listing is off, dotfiles not served', async () => {
  const c = app.client({ ip: '10.3.4.1' });
  await c.submit('/kontakt/', '/kontakt/', validContact({ email: 'ob@b.cc' }));
  await sleep(300);
  const files = fs.readdirSync(app.outbox);
  assert.ok(files.length >= 1, 'good state: a mail was written to the outbox');
  for (const f of files) for (const base of ['/data/outbox/', '/outbox/', '/uploads/outbox/', '/']) {
    const r = await raw(base + f);
    assert.equal(r.status, 404, base + f);
  }
  for (const d of ['/uploads/', '/uploads/expeditions/', '/images/', '/images/expeditions/', '/assets/', '/vendor/pico/']) {
    const r = await raw(d);
    assert.ok([404, 403].includes(r.status), `listing at ${d}: ${r.status}`);
    noMatch(r.text, /Index of/i, `directory listing at ${d}`);
  }
});

test('C3.9 non-GET methods on static/unknown paths and weird verbs are refused without a leak', async () => {
  for (const m of ['PUT', 'DELETE', 'PATCH', 'OPTIONS', 'TRACE']) {
    const r = await raw('/admin/expeditions/1', { method: m });
    assert.ok(r.status < 500, `${m} → ${r.status}`);
    noMatch(r.text, LEAK, 'leak');
  }
  for (const m of ['PUT', 'DELETE', 'PATCH']) {
    const r = await raw('/kontakt/', { method: m });
    assert.ok([403, 404].includes(r.status), `${m} /kontakt/ → ${r.status}`);
  }
});
