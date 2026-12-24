// Criterion 4: stored/reflected XSS and CSP. Source-level checks here; a DOM-level check in a real browser is in qa/browser/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { startApp, validContact, validReg, validDon, validExpedition, sleep } from './lib.js';

let app, admin, slug;
const P = {
  script: '<script>alert(1)</script>',
  img: '<img src=x onerror=alert(1)>',
  svg: '"><svg onload=alert(1)>',
  js: 'javascript:alert(1)',
  quote: `'-alert(1)-'`,
};
const ALL = `${P.script}${P.img}${P.svg}${P.js}${P.quote}`;
const RAW_BAD = [/<script>alert/i, /<img src=x/i, /"><svg onload/i, /<svg onload/i, /onerror=alert\(1\)>(?!<)/i];

function assertEscaped(text, where, { expectVisible = true } = {}) {
  for (const re of RAW_BAD) assert.ok(!re.test(text), `${where}: raw payload ${re}`);
  assert.ok(!/(?:href|src|action)\s*=\s*["']?\s*javascript:/i.test(text), `${where}: javascript: URL in an attribute`);
  if (expectVisible) assert.ok(text.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), `${where}: escaped payload not shown (good state missing)`);
}

before(async () => {
  app = await startApp();
  admin = app.client({ ip: '10.4.0.1' });
  await admin.login();
  // Admin-entered payloads in EVERY free-text field, published + featured + popular so it shows everywhere.
  const r = await admin.submit('/admin/expeditions/new', '/admin/expeditions', validExpedition({
    name: `${P.script} Xss ${P.svg}`.slice(0, 120),
    short_description: `${ALL} short desc padding`,
    description: `${ALL} ${'long description padding '.repeat(4)}`,
    location: `${P.script}${P.svg}`, region: `${P.img}${P.quote}`, coordinates: `${P.script}`,
  }));
  assert.equal(r.status, 303, 'setup: expedition with payloads accepted: ' + r.text.slice(0, 200));
  const db = app.db();
  const row = db.prepare("SELECT id, slug FROM expeditions ORDER BY id DESC LIMIT 1").get();
  db.close();
  slug = row.slug; app.xssId = row.id;
  // Alt text with payload (needs a real image)
  const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#246' } }).png().toBuffer();
  const fd = new FormData();
  fd.append('_csrf', await admin.token(`/admin/expeditions/${row.id}/edit`));
  fd.append('alt_1', `${P.svg} ${P.script} alt padding`.slice(0, 250));
  fd.append('image_1', new Blob([png], { type: 'image/png' }), 'x.png');
  const up = await admin.req('POST', `/admin/expeditions/${row.id}/images`, { body: fd });
  assert.equal(up.status, 303, 'setup: image with payload alt: ' + up.text.slice(0, 300));
  // Visitor-entered payloads everywhere
  const c = app.client({ ip: '10.4.0.2' });
  assert.equal((await c.submit('/kontakt/', '/kontakt/', validContact({ nimi: `${P.script}${P.svg}`, email: `"><svg/onload=alert(1)>@x.ee`, sonum: `${ALL} message padding` }))).status, 303);
  assert.equal((await c.submit('/registreerimine/', '/registreerimine/ekspeditsioon', validReg(slug, { nimi: `${P.script}${P.img}`, email: `<script>alert(1)</script>@x.ee`, markus: ALL }))).status, 303);
  assert.equal((await c.submit('/registreerimine/', '/registreerimine/annetus', validDon({ nimi: `${P.script}${P.svg}`, email: `<img/src=x/onerror=alert(1)>@x.ee`, sonum: ALL }))).status, 303);
});
after(async () => { await app.stop(); });

test('C4.1 admin-entered payloads are escaped on every PUBLIC page that shows them (home, list, detail, forms, 404 footer)', async () => {
  const c = app.client({ ip: '10.4.0.3' });
  for (const p of ['/', '/ekspeditsioonid/', `/ekspeditsioonid/${slug}/`, '/kontakt/', '/registreerimine/']) {
    const r = await c.get(p);
    assert.equal(r.status, 200, p);
    assertEscaped(r.text, p, { expectVisible: !['/kontakt/', '/registreerimine/'].includes(p) });
  }
  // dropdown option label in the forms must be escaped too
  const reg = await c.get('/registreerimine/');
  assert.ok(reg.text.includes('&lt;script&gt;') || reg.text.includes('Xss'), 'good state: the expedition is in the dropdown');
});

test('C4.2 detail page: payload image alt text is escaped in the attribute (no attribute break-out)', async () => {
  const r = await app.client({ ip: '10.4.0.4' }).get(`/ekspeditsioonid/${slug}/`);
  assert.ok(/alt="[^"]*&quot;&gt;&lt;svg onload&#x3D;alert\(1\)&gt;/.test(r.text) || /alt="[^"]*&lt;svg/.test(r.text), 'alt shows the escaped payload');
  { const _m = /"><svg onload/.exec(r.text); assert.ok(!_m, "unexpected match " + (_m && _m[0].slice(0,60))); }
});

test('C4.3 admin pages escape admin- and visitor-entered payloads: dashboard, edit form, delete page, messages, registrations, donations', async () => {
  for (const p of ['/admin', `/admin/expeditions/${app.xssId}/edit`, `/admin/expeditions/${app.xssId}/delete`, '/admin/messages', '/admin/registrations', '/admin/donations']) {
    const r = await admin.get(p);
    assert.equal(r.status, 200, p);
    assertEscaped(r.text, p);
  }
  // edit form inputs: payload sits inside value="..." and must not break out
  const edit = await admin.get(`/admin/expeditions/${app.xssId}/edit`);
  { const _m = /value="[^"]*"><svg onload/.exec(edit.text); assert.ok(!_m, "unexpected match " + (_m && _m[0].slice(0,60))); }
});

test('C4.4 error-state re-renders echo typed values escaped (contact, registration, donation, login, admin form)', async () => {
  const c = app.client({ ip: '10.4.0.5' });
  const k = await c.submit('/kontakt/', '/kontakt/', validContact({ nimi: ALL, email: ALL, sonum: ALL.slice(0, 5) }));
  assert.equal(k.status, 422); assertEscaped(k.text, 'contact 422', { expectVisible: false });
  const r = await c.submit('/registreerimine/', '/registreerimine/ekspeditsioon', validReg(ALL, { nimi: ALL, email: ALL, markus: ALL, telefon: ALL, osalejad: ALL }));
  assert.equal(r.status, 422); assertEscaped(r.text, 'registration 422', { expectVisible: false });
  const d = await c.submit('/registreerimine/', '/registreerimine/annetus', validDon({ summa: 'muu', muu_summa: ALL, nimi: ALL, email: ALL, sonum: ALL }));
  assert.equal(d.status, 422); assertEscaped(d.text, 'donation 422', { expectVisible: false });
  const l = await c.submit('/admin/login', '/admin/login', { email: P.svg + '@x.ee', password: 'x' });
  assert.ok([401, 422].includes(l.status), 'login status ' + l.status); assertEscaped(l.text, 'login 401', { expectVisible: false });
  const e = await admin.submit('/admin/expeditions/new', '/admin/expeditions', validExpedition({ name: ALL, depth_m: ALL, price_eur: ALL, start_date: ALL }));
  assert.equal(e.status, 422); assertEscaped(e.text, 'admin form 422', { expectVisible: false });
});

test('C4.5 reflected: payload in the URL path / query is never echoed raw (404 pages, unknown slug, admin 404)', async () => {
  const c = app.client({ ip: '10.4.0.6' });
  for (const p of ['/' + encodeURIComponent(P.script), '/ekspeditsioonid/' + encodeURIComponent(P.svg) + '/', '/?q=' + encodeURIComponent(ALL), '/kontakt/?teema=' + encodeURIComponent(ALL), '/ekspeditsioonid/?q=' + encodeURIComponent(ALL)]) {
    const r = await c.get(p);
    assertEscaped(r.text, p, { expectVisible: false });
  }
  const a = await admin.get('/admin/' + encodeURIComponent(P.script));
  assertEscaped(a.text, 'admin 404', { expectVisible: false });
});

test('C4.6 CSP: script-src has no unsafe-inline / unsafe-eval, script-src-attr none, on public, admin, error, 404 and static responses', async () => {
  const c = app.client({ ip: '10.4.0.7' });
  const paths = ['/', '/ekspeditsioonid/', `/ekspeditsioonid/${slug}/`, '/kontakt/', '/registreerimine/', '/nope', '/admin/login', '/healthz', '/js/m4.js', '/favicon.svg'];
  for (const p of paths) {
    const r = await c.get(p);
    const csp = r.headers.get('content-security-policy') || '';
    assert.ok(csp, `${p}: CSP header present`);
    const script = (csp.split(';').find((d) => d.trim().startsWith('script-src ')) || '');
    assert.ok(script, `${p}: script-src declared`);
    assert.doesNotMatch(script, /unsafe-inline|unsafe-eval|\*|https?:|data:/, `${p}: ${script}`);
    assert.match(csp, /script-src-attr 'none'/, p);
    assert.match(csp, /object-src 'none'/, p);
    assert.match(csp, /frame-ancestors 'self'/, p);
    assert.match(csp, /default-src 'self'/, p);
  }
  const admin500 = await admin.get('/admin');
  assert.match(admin500.headers.get('content-security-policy'), /script-src 'self'/);
});

test('C4.7 there is no inline <script> in rendered pages other than the ones hash-allowed by CSP, and no inline event-handler attributes', async () => {
  const c = app.client({ ip: '10.4.0.8' });
  // Module 3's head scripts: the shared one everywhere, the depth pins on Home, list and detail, the photo transition on list and detail.
  const expected = { '/': 2, '/ekspeditsioonid/': 3, [`/ekspeditsioonid/${slug}/`]: 3, '/kontakt/': 1, '/registreerimine/': 1, '/admin/login': 0 };
  for (const [p, count] of Object.entries(expected)) {
    const r = await c.get(p);
    const inline = [...r.text.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
    assert.equal(inline.length, count, `${p}: ${inline.length} inline scripts`);
    assert.doesNotMatch(r.text, /\son(click|load|error|mouseover|focus|submit)\s*=/i, p);
    const csp = r.headers.get('content-security-policy');
    for (const m of inline) {
      const { createHash } = await import('node:crypto');
      const h = `'sha256-${createHash('sha256').update(m[1].replace(/\r\n/g, '\n')).digest('base64')}'`;
      assert.ok(csp.includes(h), `${p}: inline script not covered by a CSP hash`);
    }
  }
});

test('C4.8 mail bodies keep payloads as plain text (outbox .eml is text/plain, no HTML part)', async () => {
  await sleep(300);
  const { eml } = await import('./lib.js');
  const mails = eml(app.outbox);
  assert.ok(mails.length >= 3, 'good state: mails were built');
  for (const m of mails) assert.doesNotMatch(m, /Content-Type: text\/html/i);
});
