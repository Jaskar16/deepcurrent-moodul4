// Contact form (POST /kontakt/), its mail (file outbox), the admin list of messages and the footer.
// Each test() starts its own app + DB + outbox folder.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { startTestApp, client, tokenOf, check, login, MAIL_TO } from './helpers.js';

const VALID = {
  nimi: 'Mari Maasikas',
  email: 'mari@example.com',
  teema: 'uldine',
  ekspeditsioon: '',
  sonum: 'Kas Kermadeci reisile saab ka ilma sukeldumiskogemuseta?',
  nousolek: 'jah',
};
const rows = (db) => db.prepare('SELECT * FROM contact_messages ORDER BY id').all();
const outbox = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.eml')) : []);
const footerOf = (html) => html.match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0] ?? '';

async function contactPage(base) {
  const c = client(base);
  const r = await c.req('/kontakt/');
  return { c, token: tokenOf(r.body) };
}

test('Contact: a valid message is stored, mailed to the admin, then PRG to the success text', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await contactPage(base);
  let r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, teema: 'ekspeditsioon', ekspeditsioon: 'kermadeci-suvik', _csrf: token } });
  await check(t, 'POST -> 303 back to /kontakt/ (POST/redirect/GET)', r.status === 303 && r.location === '/kontakt/', `${r.status} ${r.location}`);
  const stored = rows(db);
  const kermadec = db.prepare("SELECT id FROM expeditions WHERE slug = 'kermadeci-suvik'").get().id;
  await check(t, 'One row in contact_messages with the fields, topic code and expedition id',
    stored.length === 1 && stored[0].name === VALID.nimi && stored[0].email === VALID.email && stored[0].topic === 'ekspeditsioon' &&
      stored[0].expedition_id === kermadec && stored[0].message === VALID.sonum && stored[0].consent === 1, JSON.stringify(stored));
  const files = outbox(outboxDir);
  const eml = files.length ? fs.readFileSync(path.join(outboxDir, files[0]), 'utf8') : '';
  await check(t, 'One .eml in the outbox, To = MAIL_TO, Reply-To = the sender', files.length === 1 &&
    new RegExp(`^To: ${MAIL_TO}$`, 'm').test(eml) && /^Reply-To: .*mari@example\.com>?$/m.test(eml), eml.slice(0, 600));
  await check(t, 'Mail subject names the topic and the sender', /^Subject: /m.test(eml) &&
    eml.includes('Kontaktivorm') && (eml.includes('Mari Maasikas') || eml.includes('=?UTF-8?')), eml.match(/^Subject: .*$/m)?.[0]);
  r = await c.req('/kontakt/');
  await check(t, 'GET after the redirect shows copy-et.md\'s success text with name and e-mail, form hidden',
    r.status === 200 && r.body.includes('Aitäh, Mari Maasikas. Sõnum on kätte saadud ja vastame aadressile mari@example.com kahe tööpäeva jooksul.') &&
      /<form class="form" id="kontaktivorm"[^>]* hidden>/.test(r.body), `${r.status}`);
  r = await c.req('/kontakt/');
  await check(t, 'The result shows once: the next GET is the empty form', !r.body.includes('Aitäh, Mari') && !/id="kontaktivorm"[^>]* hidden>/.test(r.body));
});

test('Contact: invalid input -> 422 with copy-et.md messages, values kept, nothing stored or mailed', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await contactPage(base);
  let r = await c.req('/kontakt/', { method: 'POST', form: { _csrf: token } });
  await check(t, 'Empty form -> 422 with "Vormis on 5 viga" and all five field messages',
    r.status === 422 && r.body.includes('Vormis on 5 viga. Paranda need ja proovi uuesti.') &&
      ['Kirjuta oma nimi.', 'Kirjuta oma e-posti aadress.', 'Vali sõnumi teema.', 'Kirjuta oma sõnum.', 'Sõnumi saatmiseks pead andma nõusoleku.'].every((m) => r.body.includes(m)),
    `${r.status}`);
  await check(t, 'Summary links point at the fields', r.body.includes('<a href="#k-nimi">Kirjuta oma nimi.</a>') && r.body.includes('<a href="#k-nousolek">'));
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, email: 'mari@', teema: 'meedia', sonum: 'Lühike', _csrf: token } });
  await check(t, 'Bad e-mail + short message -> "Vormis on 2 viga" with both messages', r.status === 422 &&
    r.body.includes('Vormis on 2 viga.') && r.body.includes('Kontrolli e-posti aadressi. Õige kuju on näiteks nimi@domeen.ee.') && r.body.includes('Sõnum peab olema vähemalt 10 märki pikk.'), `${r.status}`);
  await check(t, 'Typed values come back: name, e-mail, topic, message, consent',
    r.body.includes('value="Mari Maasikas"') && r.body.includes('value="mari@"') && /value="meedia" checked/.test(r.body) &&
      r.body.includes('>Lühike</textarea>') && /name="nousolek" type="checkbox" value="jah"[^>]* checked/.test(r.body));
  await check(t, 'Invalid fields carry aria-invalid and a visible message', /id="k-email"[^>]*aria-invalid="true"/.test(r.body) &&
    r.body.includes('<p class="form-field__error" id="k-email-viga">Kontrolli e-posti aadressi'));
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, nimi: 'x'.repeat(101), sonum: 'y'.repeat(2001), _csrf: token } });
  await check(t, 'Max lengths: name 101 and message 2001 -> both messages', r.status === 422 &&
    r.body.includes('Nimi võib olla kuni 100 märki.') && r.body.includes('Sõnum võib olla kuni 2 000 märki.'), `${r.status}`);
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, email: `${'a'.repeat(250)}@example.com`, _csrf: token } });
  await check(t, 'E-mail over 254 characters -> 422', r.status === 422, `${r.status}`);
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, nousolek: '', _csrf: token } });
  await check(t, 'No consent -> 422 with the consent message', r.status === 422 && r.body.includes('Sõnumi saatmiseks pead andma nõusoleku.'), `${r.status}`);
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, teema: 'muu', _csrf: token } });
  await check(t, 'Unknown topic -> 422 "Vali sõnumi teema."', r.status === 422 && r.body.includes('Vali sõnumi teema.'), `${r.status}`);
  await check(t, 'No row and no outbox file after the rejected submissions', rows(db).length === 0 && outbox(outboxDir).length === 0,
    `${rows(db).length} rows, ${outbox(outboxDir).length} files`);
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, sonum: 'Rida üks\r\nkaks', _csrf: token } });
  await check(t, 'A browser CRLF counts as one character (10-character message with a line break is accepted)', r.status === 303, `${r.status}`);
});

test('Contact: CR/LF in mail header values is refused (header injection)', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await contactPage(base);
  let r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, nimi: 'Mari\r\nBcc: victim@example.com', _csrf: token } });
  await check(t, 'Name with CR/LF + Bcc -> 422', r.status === 422 && r.body.includes('Nimi peab olema ühel real.'), `${r.status}`);
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, nimi: 'Mari\nBcc: victim@example.com', _csrf: token } });
  await check(t, 'Name with a bare LF -> 422', r.status === 422, `${r.status}`);
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, email: 'mari@example.com\r\nBcc: victim@example.com', _csrf: token } });
  await check(t, 'E-mail with CR/LF -> 422', r.status === 422, `${r.status}`);
  await check(t, 'Nothing stored, nothing in the outbox, no Bcc anywhere', rows(db).length === 0 && outbox(outboxDir).length === 0);
});

test('Contact: no CSRF token -> 403 with copy-et.md text, nothing stored', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c } = await contactPage(base);
  let r = await c.req('/kontakt/', { method: 'POST', form: VALID });
  await check(t, 'POST without _csrf -> 403 "Vorm aegus"', r.status === 403 && r.body.includes('<h1>Vorm aegus</h1>') && r.body.includes('Lehe seanss aegus ja vormi ei saadetud. Mine tagasi, laadi leht uuesti ja proovi veel kord.'), `${r.status}`);
  r = await client(base).req('/kontakt/', { method: 'POST', form: { ...VALID, _csrf: 'vale' } });
  await check(t, 'POST with a wrong token and no session -> 403', r.status === 403, `${r.status}`);
  await check(t, 'No row, no outbox file', rows(db).length === 0 && outbox(outboxDir).length === 0);
});

test('Contact: honeypot filled -> looks like success, nothing stored or mailed', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await contactPage(base);
  let r = await c.req('/kontakt/', { method: 'GET' });
  await check(t, 'The honeypot field is in a hidden, aria-hidden block', /<div hidden aria-hidden="true">[\s\S]*?name="veebileht"/.test(r.body));
  r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, veebileht: 'https://spam.example', _csrf: token } });
  await check(t, 'POST -> 303 like a real message', r.status === 303, `${r.status}`);
  await check(t, 'No row, no outbox file', rows(db).length === 0 && outbox(outboxDir).length === 0, `${rows(db).length} / ${outbox(outboxDir).length}`);
});

test('Contact: rate limit per IP -> 429, the extra message is not stored', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t, { contactLimit: 3 });
  const { c, token } = await contactPage(base);
  const statuses = [];
  for (let i = 0; i < 4; i++) {
    const r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, sonum: `${VALID.sonum} (${i})`, _csrf: token } });
    statuses.push(r.status);
    if (i === 3) {
      await check(t, '4th POST -> 429 with the "Liiga palju" text and the typed values', r.status === 429 &&
        r.body.includes('Liiga palju sõnumeid lühikese aja jooksul.') && r.body.includes('value="Mari Maasikas"'), `${r.status}`);
    }
  }
  await check(t, 'First three accepted (303), three rows and three mails', statuses.slice(0, 3).every((s) => s === 303) &&
    rows(db).length === 3 && outbox(outboxDir).length === 3, `${statuses} ${rows(db).length} ${outbox(outboxDir).length}`);
});

test('Contact: mail failure -> the message is still stored, the user sees the failure text, no stack trace', async (t) => {
  const failing = { send: async () => { throw new Error('SMTP connection refused (test)'); } };
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  t.after(() => { console.error = orig; });
  const { base, db } = await startTestApp(t, { mailer: failing });
  const { c, token } = await contactPage(base);
  let r = await c.req('/kontakt/', { method: 'POST', form: { ...VALID, _csrf: token } });
  await check(t, 'POST -> 303 (PRG) even though the mail failed', r.status === 303, `${r.status}`);
  await check(t, 'The row is stored', rows(db).length === 1 && rows(db)[0].email === VALID.email);
  r = await c.req('/kontakt/');
  await check(t, 'GET shows copy-et.md\'s failure text with the typed values, no success text',
    r.body.includes('Sõnumi saatmine ei õnnestunud. Proovi mõne minuti pärast uuesti või kirjuta otse aadressile info@deepcurrent.example.') &&
      r.body.includes('value="Mari Maasikas"') && !r.body.includes('Sõnum on kätte saadud'));
  await check(t, 'No stack trace or error text on the page', !/SMTP connection refused|at .*\.js:\d+/.test(r.body));
  await check(t, 'The server log names the stored message id', errors.some((e) => /Contact mail \d+ not sent/.test(e)), errors.join(' | '));
});

test('Contact: the outbox is never served over HTTP', async (t) => {
  const { base, outboxDir } = await startTestApp(t);
  const { c, token } = await contactPage(base);
  await c.req('/kontakt/', { method: 'POST', form: { ...VALID, _csrf: token } });
  const [file] = outbox(outboxDir);
  for (const p of [`/outbox/${file}`, `/data/outbox/${file}`, `/${file}`, '/data/', '/outbox/']) {
    const r = await c.req(p);
    await check(t, `GET ${p} -> 404, no mail content`, r.status === 404 && !r.body.includes('Kontaktivorm'), `${r.status}`);
  }
});

test('Admin: contact messages list needs login, escapes content, newest first, 20 per page', async (t) => {
  const { base, db } = await startTestApp(t);
  let r = await client(base).req('/admin/messages');
  await check(t, 'Without login -> 303 to /admin/login', r.status === 303 && r.location === '/admin/login', `${r.status} ${r.location}`);
  const insert = db.prepare(`INSERT INTO contact_messages (name, email, topic, message, consent, created_at)
    VALUES (?, ?, 'uldine', ?, 1, datetime('2027-01-01', ? || ' minutes'))`);
  for (let i = 1; i <= 24; i++) insert.run(`Saatja ${i}`, `s${i}@example.com`, `Sõnum number ${i} on siin.`, String(i));
  insert.run('<script>alert(1)</script>', 'x@example.com', '<img src=x onerror=alert(2)>', '25');
  const c = client(base);
  await login(c);
  r = await c.req('/admin/messages');
  const names = [...r.body.matchAll(/<th scope="row">([^<]*)<\/th>/g)].map((m) => m[1]);
  await check(t, 'Page 1: 20 messages, newest first (the stored script is first)', r.status === 200 && names.length === 20 &&
    names[0] === '&lt;script&gt;alert(1)&lt;/script&gt;' && names[1] === 'Saatja 24' && names[19] === 'Saatja 6', names.slice(0, 3).join());
  await check(t, 'Stored HTML is escaped (no live <script> or <img onerror>)', !r.body.includes('<script>alert(1)') &&
    !r.body.includes('<img src=x') && r.body.includes('&lt;img src&#x3D;x onerror&#x3D;alert(2)&gt;'));
  await check(t, 'Page 1 links to page 2, says "Lehekülg 1 / 2"', r.body.includes('href="/admin/messages?lk=2"') && r.body.includes('Lehekülg 1 / 2'));
  r = await c.req('/admin/messages?lk=2');
  const names2 = [...r.body.matchAll(/<th scope="row">([^<]*)<\/th>/g)].map((m) => m[1]);
  await check(t, 'Page 2: the 5 oldest', names2.join() === 'Saatja 5,Saatja 4,Saatja 3,Saatja 2,Saatja 1', names2.join());
  for (const [q, want] of [['?lk=99', 'Lehekülg 2 / 2'], ['?lk=0', 'Lehekülg 1 / 2'], ['?lk=abc', 'Lehekülg 1 / 2'], ['?lk=1%20OR%201=1', 'Lehekülg 1 / 2']]) {
    r = await c.req(`/admin/messages${q}`);
    await check(t, `${decodeURIComponent(q)} -> 200, ${want}`, r.status === 200 && r.body.includes(want), `${r.status}`);
  }
  r = await c.req('/admin');
  await check(t, 'Dashboard links to the messages list', r.body.includes('href="/admin/messages"'));
});

test('Footer: expedition links come from published data, cookie line present', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  const links = (html) => [...footerOf(html).matchAll(/href="\/ekspeditsioonid\/([^"/]+)\/"/g)].map((m) => m[1]);
  let r = await c.req('/');
  await check(t, 'Footer links the three featured expeditions with the copy names', links(r.body).join() === 'mustad-suitsetajad,kermadeci-suvik,frami-vain' &&
    footerOf(r.body).includes('>Kermadeci süvik</a>'), links(r.body).join());
  await check(t, 'Cookie line from copy-et.md in the footer', footerOf(r.body).includes('Kasutame ainult vormide turvalisuseks vajalikku küpsist.'));
  db.prepare("UPDATE expeditions SET published = 0 WHERE slug = 'kermadeci-suvik'").run();
  for (const p of ['/', '/ekspeditsioonid/', '/kontakt/', '/registreerimine/', '/ekspeditsioonid/frami-vain/', '/ei-ole-sellist']) {
    r = await c.req(p);
    const l = links(r.body);
    await check(t, `${p}: unpublished kermadeci-suvik gone from the footer, the others stay`, l.join() === 'mustad-suitsetajad,frami-vain', l.join());
  }
  for (const slug of links(r.body)) {
    const res = await c.req(`/ekspeditsioonid/${slug}/`);
    await check(t, `Footer link /ekspeditsioonid/${slug}/ -> 200`, res.status === 200, `${res.status}`);
  }
});
