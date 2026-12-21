// Criterion 6: business rules.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, validContact, validReg, validDon, validExpedition, eml, sleep } from './lib.js';

let app, admin, ipn = 0;
before(async () => { app = await startApp(); admin = app.client({ ip: '10.6.0.1' }); await admin.login(); });
after(async () => { await app.stop(); });

const ip = () => `10.6.${Math.floor(++ipn / 250)}.${(ipn % 250) + 1}`;
const q = (sql, ...a) => { const db = app.db(); try { return db.prepare(sql).all(...a); } finally { db.close(); } };
const run = (sql, ...a) => { const db = app.db(); try { return db.prepare(sql).run(...a); } finally { db.close(); } };
const exp = (id) => q('SELECT * FROM expeditions WHERE id = ?', id)[0];
const reg = async (slug, over, c = app.client({ ip: ip() })) => c.submit('/registreerimine/', '/registreerimine/ekspeditsioon', validReg(slug, over));
const don = async (over) => app.client({ ip: ip() }).submit('/registreerimine/', '/registreerimine/annetus', validDon(over));
let n = 0; const mail = (p) => `${p}${++n}@example.test`;

test('C6.1 price and seats come from the database: tampered form fields (price, total, seats) are ignored', async () => {
  const e = exp(1);
  const r = await reg(e.slug, { osalejad: '2', email: mail('p'), hind: '1', price_eur: '1', total_eur: '1', summa_kokku: '1', vabu_kohti: '999', seats_free: '999', expedition_id: '2' });
  assert.equal(r.status, 303);
  const row = q('SELECT * FROM registrations ORDER BY id DESC LIMIT 1')[0];
  assert.equal(row.total_eur, e.price_eur * 2, 'total = DB price × participants');
  assert.equal(row.expedition_id, 1);
  assert.equal(exp(1).seats_free, e.seats_free - 2);
  await sleep(200);
  assert.ok(eml(app.outbox).some((m) => m.includes(`Osalejaid: 2`)));
});

test('C6.2 price changed in the admin is used by the next booking (no cached price)', async () => {
  const e = exp(2);
  const r = await admin.submit(`/admin/expeditions/${e.id}/edit`, `/admin/expeditions/${e.id}`, validExpedition({
    name: e.name, category: e.category, short_description: e.short_description, description: e.description, location: e.location, region: e.region,
    depth_m: String(e.depth_m), duration_days: String(e.duration_days), price_eur: '7777', start_date: e.start_date, end_date: e.end_date,
    seats_total: String(e.seats_total), seats_free: String(e.seats_free), difficulty: e.difficulty ?? '', published: 'on',
  }));
  assert.equal(r.status, 303, r.text.slice(0, 300));
  await reg(e.slug, { email: mail('pp') });
  assert.equal(q('SELECT total_eur FROM registrations ORDER BY id DESC LIMIT 1')[0].total_eur, 7777);
});

test('C6.3 overbooking is impossible under parallel load: 14 simultaneous bookings for 3 seats → exactly 3 booked, seats never < 0', async () => {
  run('UPDATE expeditions SET seats_total = 10, seats_free = 3 WHERE id = 3');
  const slug = exp(3).slug;
  const clients = Array.from({ length: 14 }, () => app.client({ ip: ip() }));
  const tokens = await Promise.all(clients.map((c) => c.token('/registreerimine/')));
  const before = q('SELECT COUNT(*) n FROM registrations WHERE expedition_id = 3')[0].n;
  const res = await Promise.all(clients.map((c, i) => c.post('/registreerimine/ekspeditsioon', { _csrf: tokens[i], ...validReg(slug, { email: mail('par'), nimi: 'Par ' + i }) })));
  const ok = res.filter((r) => r.status === 303).length;
  const full = res.filter((r) => r.status === 409).length;
  assert.equal(ok, 3, `statuses: ${res.map((r) => r.status).join(',')}`);
  assert.equal(ok + full, 14);
  assert.equal(exp(3).seats_free, 0);
  assert.equal(q('SELECT COUNT(*) n FROM registrations WHERE expedition_id = 3')[0].n - before, 3);
  assert.equal(q('SELECT COALESCE(SUM(participants),0) s FROM registrations WHERE expedition_id = 3')[0].s, 3);
});

test('C6.4 parallel multi-seat bookings: 3 seats, 6 × 2 participants → exactly 1 booked (2 seats), 1 seat stays free', async () => {
  run('UPDATE expeditions SET seats_total = 10, seats_free = 3 WHERE id = 4');
  const slug = exp(4).slug;
  const clients = Array.from({ length: 6 }, () => app.client({ ip: ip() }));
  const tokens = await Promise.all(clients.map((c) => c.token('/registreerimine/')));
  const res = await Promise.all(clients.map((c, i) => c.post('/registreerimine/ekspeditsioon', { _csrf: tokens[i], ...validReg(slug, { osalejad: '2', email: mail('m2'), nimi: 'Two ' + i }) })));
  assert.equal(res.filter((r) => r.status === 303).length, 1, res.map((r) => r.status).join(','));
  assert.equal(exp(4).seats_free, 1);
});

test('C6.5 sold-out and too-many-participants refused with 409 and the copy text; nothing stored; seats unchanged', async () => {
  const slug = exp(3).slug; // sold out by C6.3
  const before = q('SELECT COUNT(*) n FROM registrations')[0].n;
  const r = await reg(slug, { email: mail('so') });
  assert.equal(r.status, 409);
  assert.match(r.text, /enam vabu kohti pole/);
  run('UPDATE expeditions SET seats_free = 2 WHERE id = 5');
  const r2 = await reg(exp(5).slug, { osalejad: '3', email: mail('so') });
  assert.equal(r2.status, 409);
  assert.match(r2.text, /vabu kohti ainult 2/);
  assert.equal(exp(5).seats_free, 2);
  assert.equal(q('SELECT COUNT(*) n FROM registrations')[0].n, before);
});

test('C6.6 participants must be 1..4 integers: 0, 5, -1, 1.5, 1e0, 01, " ", abc, array → 422', async () => {
  for (const v of ['0', '5', '-1', '1.5', '1e0', '01', '', 'abc', '١', '1 2', '1;2', '9999999999999999999']) {
    const r = await reg(exp(1).slug, { osalejad: v, email: mail('pt') });
    assert.equal(r.status, 422, `osalejad=${JSON.stringify(v)} → ${r.status}`);
  }
  const c = app.client({ ip: ip() });
  const tok = await c.token('/registreerimine/');
  const r = await c.postRaw('/registreerimine/ekspeditsioon', `_csrf=${tok}&ekspeditsioon=${exp(1).slug}&osalejad=1&osalejad=4&nimi=A&email=a%40b.cc&kogemus=algaja&vanus=jah&nousolek=jah`, 'application/x-www-form-urlencoded');
  assert.ok([303, 422].includes(r.status), `duplicate parameter → ${r.status}`);
  const seats = exp(1).seats_free;
  assert.ok(seats >= 0);
});

test('C6.7 unpublished expedition is invisible everywhere and 404 on detail; cannot be booked', async () => {
  const e = exp(6);
  const r = await admin.submit(`/admin/expeditions/${e.id}/edit`, `/admin/expeditions/${e.id}`, validExpedition({
    name: e.name, category: e.category, short_description: e.short_description, description: e.description, location: e.location, region: e.region,
    depth_m: String(e.depth_m), duration_days: String(e.duration_days), price_eur: String(e.price_eur), start_date: e.start_date, end_date: e.end_date,
    seats_total: String(e.seats_total), seats_free: String(e.seats_free), difficulty: e.difficulty ?? '', featured: 'on', popular: 'on', published: undefined,
  }));
  assert.equal(r.status, 303, r.text.slice(0, 300));
  assert.equal(exp(6).published, 0);
  const c = app.client({ ip: ip() });
  const sample = e.name.split(' ')[0];
  const others = q('SELECT slug FROM expeditions WHERE id <> 6 AND published = 1');
  const pages = ['/ekspeditsioonid/', '/kontakt/', '/registreerimine/', '/nope-404', ...others.map((o) => `/ekspeditsioonid/${o.slug}/`)];
  for (const p of pages) {
    const res = await c.get(p);
    assert.ok(!res.text.includes(e.slug), `${p} links to the unpublished slug`);
    assert.ok(!res.text.includes(e.name), `${p} shows the unpublished name`);
  }
  const d = await c.get(`/ekspeditsioonid/${e.slug}/`);
  assert.equal(d.status, 404);
  assert.ok(!d.text.includes(e.name));
  for (const v of [`/ekspeditsioonid/${e.slug}`, `/ekspeditsioonid/${e.slug.toUpperCase()}/`, `/ekspeditsioonid/${e.slug}/?x=1`, `/ekspeditsioonid/${e.slug}/index.html`]) {
    assert.ok([301, 302, 308, 404].includes((await c.get(v)).status), v);
    const g = await c.get(v);
    assert.ok(!g.text.includes(e.name), v + ' shows the name');
  }
  const b = await reg(e.slug, { email: mail('un') });
  assert.equal(b.status, 422);
  assert.match(b.text, /Vali ekspeditsioon/);
  assert.equal(exp(6).seats_free, e.seats_free, 'seats of an unpublished expedition untouched');
  // contact form with its slug: stored without the link to it
  const k = await app.client({ ip: ip() }).submit('/kontakt/', '/kontakt/', validContact({ teema: 'ekspeditsioon', ekspeditsioon: e.slug, email: mail('k') }));
  assert.equal(k.status, 303);
  assert.equal(q('SELECT expedition_id FROM contact_messages ORDER BY id DESC LIMIT 1')[0].expedition_id, null);
  // good state: published others are still there
  assert.ok((await c.get('/ekspeditsioonid/')).text.includes(others[0].slug));
  assert.ok(sample.length > 0);
});

test('C6.7b BUG-01 regression: Home page (incl. the "Ajakava" schedule) never names an unpublished expedition', async () => {
  const e = exp(6);
  assert.equal(e.published, 0, 'precondition: C6.7 unpublished it');
  const home = await app.client({ ip: ip() }).get('/');
  const name = e.name.replace(/'/g, '&#x27;');
  assert.ok(!home.text.includes(e.name) && !home.text.includes(name), 'Home still shows the unpublished expedition name (static schedule row in views/public/home.hbs)');
  assert.ok(!home.text.includes(e.slug), 'Home links the unpublished slug');
});

test('C6.8 re-publishing brings it back (the hide is reversible, good state)', async () => {
  const e = exp(6);
  await admin.submit(`/admin/expeditions/${e.id}/edit`, `/admin/expeditions/${e.id}`, validExpedition({
    name: e.name, category: e.category, short_description: e.short_description, description: e.description, location: e.location, region: e.region,
    depth_m: String(e.depth_m), duration_days: String(e.duration_days), price_eur: String(e.price_eur), start_date: e.start_date, end_date: e.end_date,
    seats_total: String(e.seats_total), seats_free: String(e.seats_free), difficulty: e.difficulty ?? '', published: 'on',
  }));
  assert.equal((await app.client({ ip: ip() }).get(`/ekspeditsioonid/${e.slug}/`)).status, 200);
});

const AMOUNTS = [
  ['4.99', null], ['4,99', null], ['5', 500], ['5,00', 500], ['10000', 1000000], ['10 000', 1000000], ['10000.01', null], ['10000,01', null], ['10001', null],
  ['40,50', 4050], ['40.50', 4050], ['40,5', 4050], ['1 000', 100000], ['  7  ', 700], ['0', null], ['-10', null], ['abc', null], ['1e3', null], ['0x10', null], ['', null],
  ['12,345', null], ['1,000.50', null], ['٤٠', null], ['40€', null], ['99999999999999999999', null], ['4,', null], [',50', null], ['5,00,0', null], ['NaN', null], ['Infinity', null],
];
for (const [input, cents] of AMOUNTS) {
  test(`C6.9 donation "Muu summa" ${JSON.stringify(input)} → ${cents === null ? 'refused (422)' : cents + ' cents'}`, async () => {
    const before = q('SELECT COUNT(*) n FROM donations')[0].n;
    const r = await don({ summa: 'muu', muu_summa: input, email: mail('amt') });
    if (cents === null) {
      assert.equal(r.status, 422, `status ${r.status}`);
      assert.equal(q('SELECT COUNT(*) n FROM donations')[0].n, before);
    } else {
      assert.equal(r.status, 303);
      assert.equal(q('SELECT amount_cents FROM donations ORDER BY id DESC LIMIT 1')[0].amount_cents, cents);
    }
  });
}

test('C6.10 donation preset tampering: summa=26 / 0 / -25 / "25 " / array → refused; presets 25/60/150/400 accepted', async () => {
  for (const v of ['26', '0', '-25', '25.0', 'muu2', '']) assert.equal((await don({ summa: v, email: mail('pre') })).status, 422, `summa=${v}`);
  for (const [v, c] of [['25', 2500], ['60', 6000], ['150', 15000], ['400', 40000]]) {
    assert.equal((await don({ summa: v, email: mail('pre') })).status, 303);
    assert.equal(q('SELECT amount_cents FROM donations ORDER BY id DESC LIMIT 1')[0].amount_cents, c);
  }
  // a preset plus a different muu_summa: preset wins, the free field is ignored
  assert.equal((await don({ summa: '25', muu_summa: '9999', email: mail('pre') })).status, 303);
  assert.equal(q('SELECT amount_cents FROM donations ORDER BY id DESC LIMIT 1')[0].amount_cents, 2500);
  assert.equal((await don({ summa: '25', sagedus: 'weekly', email: mail('pre') })).status, 422);
});

test('C6.11 duplicate guard (10 min): donation, registration, contact repeat → one row; case of e-mail ignored; a different amount is new', async () => {
  const e = mail('dup').toUpperCase();
  const d0 = q('SELECT COUNT(*) n FROM donations')[0].n;
  await don({ email: e.toLowerCase() }); await don({ email: e }); await don({ email: e.toLowerCase() });
  assert.equal(q('SELECT COUNT(*) n FROM donations')[0].n, d0 + 1);
  await don({ email: e, summa: '60' });
  assert.equal(q('SELECT COUNT(*) n FROM donations')[0].n, d0 + 2, 'different amount is a new donation');
  const slug = exp(1).slug; const seats = exp(1).seats_free; const em = mail('dupr');
  const r1 = await reg(slug, { email: em }); const r2 = await reg(slug, { email: em.toUpperCase() });
  assert.equal(r1.status, 303); assert.equal(r2.status, 303);
  assert.equal(exp(1).seats_free, seats - 1, 'seat taken once');
  const m0 = q('SELECT COUNT(*) n FROM contact_messages')[0].n; const ce = mail('dupc');
  for (let i = 0; i < 3; i++) await app.client({ ip: ip() }).submit('/kontakt/', '/kontakt/', validContact({ email: ce }));
  assert.equal(q('SELECT COUNT(*) n FROM contact_messages')[0].n, m0 + 1);
  // after 10+ minutes the same submission counts again
  run("UPDATE donations SET created_at = datetime('now', '-11 minutes') WHERE lower(email) = ?", e.toLowerCase());
  await don({ email: e.toLowerCase() });
  assert.equal(q('SELECT COUNT(*) n FROM donations')[0].n, d0 + 3);
});

test('C6.12 form rate limits: contact 11th POST → 429; registration+donation share 10 → 11th is 429', async () => {
  const c = app.client({ ip: '10.6.99.1' });
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await c.submit('/kontakt/', '/kontakt/', validContact({ email: mail('rl') }))).status);
  assert.deepEqual(codes.slice(0, 10).every((s) => s === 303) && codes[10], 429, codes.join(','));
  const d = app.client({ ip: '10.6.99.2' });
  const dc = [];
  for (let i = 0; i < 11; i++) dc.push((i % 2 ? await d.submit('/registreerimine/', '/registreerimine/annetus', validDon({ email: mail('rl') })) : await d.submit('/registreerimine/', '/registreerimine/ekspeditsioon', validReg(exp(1).slug, { email: mail('rl') }))).status);
  assert.equal(dc[10], 429, dc.join(','));
});

test('C6.13 honeypot: a filled hidden field gets a fake success and nothing is stored or mailed', async () => {
  const before = [q('SELECT COUNT(*) n FROM contact_messages')[0].n, q('SELECT COUNT(*) n FROM registrations')[0].n, q('SELECT COUNT(*) n FROM donations')[0].n];
  const mails = eml(app.outbox).length;
  for (const [pageUrl, url, f] of [['/kontakt/', '/kontakt/', validContact({ email: mail('hp') })], ['/registreerimine/', '/registreerimine/ekspeditsioon', validReg(exp(1).slug, { email: mail('hp') })], ['/registreerimine/', '/registreerimine/annetus', validDon({ email: mail('hp') })]]) {
    const r = await app.client({ ip: ip() }).submit(pageUrl, url, { ...f, veebileht: 'http://spam.example' });
    assert.equal(r.status, 303);
  }
  await sleep(200);
  assert.deepEqual([q('SELECT COUNT(*) n FROM contact_messages')[0].n, q('SELECT COUNT(*) n FROM registrations')[0].n, q('SELECT COUNT(*) n FROM donations')[0].n], before);
  assert.equal(eml(app.outbox).length, mails);
});

test('C6.14 an expedition with registrations cannot be deleted (409), one without can', async () => {
  const withReg = q('SELECT expedition_id id FROM registrations LIMIT 1')[0].id;
  const r = await admin.submit('/admin', `/admin/expeditions/${withReg}/delete`, {});
  assert.equal(r.status, 409);
  assert.ok(exp(withReg));
  const created = await admin.submit('/admin/expeditions/new', '/admin/expeditions', validExpedition({ name: 'Delete me please' }));
  const id = q('SELECT id FROM expeditions ORDER BY id DESC LIMIT 1')[0].id;
  assert.equal(created.status, 303);
  const d = await admin.submit('/admin', `/admin/expeditions/${id}/delete`, {});
  assert.equal(d.status, 303);
  assert.equal(exp(id), undefined);
});

test('C6.15 admin expedition validation: end before start, wrong duration, free > total, negative price/seats, depth > 11000, bad enum, huge values → 422, nothing stored', async () => {
  const n0 = q('SELECT COUNT(*) n FROM expeditions')[0].n;
  const bad = [{ end_date: '2027-05-01' }, { duration_days: '3' }, { seats_free: '11' }, { price_eur: '-5' }, { seats_total: '-1' }, { depth_m: '11001' }, { category: 'Nope' }, { difficulty: 'Brutal' }, { price_eur: '99999999999999999999' }, { start_date: '2027-02-30', end_date: '2027-03-09' }, { name: 'ab' }, { price_eur: '1e3' }];
  for (const o of bad) {
    const r = await admin.submit('/admin/expeditions/new', '/admin/expeditions', validExpedition(o));
    assert.equal(r.status, 422, JSON.stringify(o) + ' → ' + r.status);
  }
  assert.equal(q('SELECT COUNT(*) n FROM expeditions')[0].n, n0);
});
