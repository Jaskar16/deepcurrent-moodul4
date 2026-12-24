// Registration form (POST /registreerimine/ekspeditsioon): validation, seats + price from the database,
// the overbooking race, duplicates, mails (file outbox), mail failure, honeypot, rate limit.
// CSRF (403 without / with a wrong token) is in test/public.test.js. Each test() has its own app + DB.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { startTestApp, client, tokenOf, check, MAIL_TO } from './helpers.js';
import { TAKE_SEATS_SQL } from '../src/routes/register.js';

const VALID = {
  ekspeditsioon: 'kermadeci-suvik',
  osalejad: '2',
  nimi: 'Mari Maasikas',
  email: 'mari@example.com',
  telefon: '+372 5555 0001',
  kogemus: 'moningane',
  markus: 'Taimetoitlane.',
  vanus: 'jah',
  nousolek: 'jah',
};
const URL = '/registreerimine/ekspeditsioon';
const rows = (db) => db.prepare('SELECT * FROM registrations ORDER BY id').all();
const seats = (db, slug = 'kermadeci-suvik') => db.prepare('SELECT seats_free AS n FROM expeditions WHERE slug = ?').get(slug).n;
const outbox = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.eml')).sort() : []);
const mails = (dir) => outbox(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));

async function formPage(base) {
  const c = client(base);
  const r = await c.req('/registreerimine/');
  return { c, token: tokenOf(r.body) };
}

test('Registration: valid -> stored with the DB price, seats taken, 2 mails, PRG to the success text', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const before = seats(db);
  const { c, token } = await formPage(base);
  // A price or seat count sent by the form is ignored: the server reads both from the database.
  let r = await c.req(URL, { method: 'POST', form: { ...VALID, hind_eur: '1', total_eur: '1', kohti_vabu: '99', _csrf: token } });
  await check(t, 'POST -> 303 to /registreerimine/#ekspeditsioon', r.status === 303 && r.location === '/registreerimine/#ekspeditsioon', `${r.status} ${r.location}`);
  const stored = rows(db);
  const exp = db.prepare("SELECT id, price_eur FROM expeditions WHERE slug = 'kermadeci-suvik'").get();
  await check(t, 'One row with the fields; total_eur = 2 x the price in the database (8 400 €)',
    stored.length === 1 && stored[0].expedition_id === exp.id && stored[0].participants === 2 && stored[0].name === VALID.nimi &&
      stored[0].email === VALID.email && stored[0].phone === VALID.telefon && stored[0].experience === 'moningane' &&
      stored[0].notes === VALID.markus && stored[0].adult === 1 && stored[0].consent === 1 && stored[0].total_eur === 2 * exp.price_eur && exp.price_eur === 8400,
    JSON.stringify(stored));
  await check(t, 'Free seats went down by 2 (3 -> 1)', seats(db) === before - 2 && before === 3, `${before} -> ${seats(db)}`);
  const [m1, m2] = mails(outboxDir);
  await check(t, 'Two .eml files: confirmation To the participant, notice To MAIL_TO with Reply-To',
    outbox(outboxDir).length === 2 && /^To: .*mari@example\.com>?$/m.test(m1) && new RegExp(`^To: ${MAIL_TO}$`, 'm').test(m2) && /^Reply-To: .*mari@example\.com>?$/m.test(m2),
    `${outbox(outboxDir).length} files`);
  r = await c.req('/registreerimine/');
  await check(t, 'GET shows copy-et.md\'s success text (2 kohta, name, date, e-mail), form hidden',
    r.body.includes('Aitäh, Mari Maasikas. Registreerimine on vastu võetud: 2 kohta ekspeditsioonil „Kermadeci süviku põhjas“') &&
      r.body.includes('Kinnituse saadame aadressile mari@example.com. Kuna see on õppetöö leht, päris kinnitust ega arvet ei tule.') &&
      /<form class="form" id="registreerimisvorm"[^>]* hidden>/.test(r.body), r.body.match(/Aitäh[^<]*/)?.[0]);
  r = await c.req('/registreerimine/');
  await check(t, 'The result shows once', !r.body.includes('Aitäh, Mari') && !/id="registreerimisvorm"[^>]* hidden>/.test(r.body));
});

test('Registration: invalid input -> 422 with copy-et.md messages, values kept, nothing stored or mailed', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req(URL, { method: 'POST', form: { _csrf: token } });
  const msgs = ['Vali ekspeditsioon.', 'Osalejate arv peab olema 1 kuni 4.', 'Kirjuta oma ees- ja perekonnanimi.', 'Kirjuta oma e-posti aadress.',
    'Vali oma kogemuse tase.', 'Ekspeditsioonidel saavad osaleda vähemalt 18-aastased.', 'Registreerumiseks pead andma nõusoleku.'];
  await check(t, 'Empty form -> 422 "Vormis on 7 viga" and all seven messages', r.status === 422 && r.body.includes('Vormis on 7 viga.') && msgs.every((m) => r.body.includes(m)), `${r.status}`);
  await check(t, 'Summary links point at the fields', r.body.includes('<a href="#r-ekspeditsioon">Vali ekspeditsioon.</a>') && r.body.includes('<a href="#r-kogemus">'));
  r = await c.req(URL, { method: 'POST', form: { ...VALID, osalejad: '5', telefon: '5555', email: 'mari@', _csrf: token } });
  await check(t, '5 participants, bad phone, bad e-mail -> 3 messages', r.status === 422 && r.body.includes('Vormis on 3 viga.') &&
    r.body.includes('Kontrolli telefoninumbrit. Kasuta riigikoodiga kuju, näiteks +372 000 0001.') && r.body.includes('Kontrolli e-posti aadressi'), `${r.status}`);
  await check(t, 'Typed values come back (expedition selected, name, e-mail, experience, checkboxes)',
    /value="kermadeci-suvik"[^>]* selected/.test(r.body) && r.body.includes('value="Mari Maasikas"') && r.body.includes('value="mari@"') &&
      /value="moningane" checked/.test(r.body) && /id="r-vanus"[^>]* checked/.test(r.body) && r.body.includes('>Taimetoitlane.</textarea>'));
  for (const [label, form] of [['participants "0"', { osalejad: '0' }], ['participants "2.5"', { osalejad: '2.5' }], ['name 101', { nimi: 'x'.repeat(101) }],
    ['notes 2001', { markus: 'y'.repeat(2001) }], ['no 18+', { vanus: '' }], ['no consent', { nousolek: '' }], ['unknown experience', { kogemus: 'meister' }]]) {
    r = await c.req(URL, { method: 'POST', form: { ...VALID, ...form, _csrf: token } });
    await check(t, `${label} -> 422`, r.status === 422, `${r.status}`);
  }
  await check(t, 'No row, no mail, seats unchanged after the rejected submissions', rows(db).length === 0 && outbox(outboxDir).length === 0 && seats(db) === 3,
    `${rows(db).length} rows, ${outbox(outboxDir).length} files, ${seats(db)} seats`);
});

test('Registration: header injection in the name is refused (CR/LF), nothing stored or mailed', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  const r = await c.req(URL, { method: 'POST', form: { ...VALID, nimi: 'Mari\r\nBcc: victim@example.com', _csrf: token } });
  await check(t, 'Name with CR/LF -> 422 "Nimi peab olema ühel real."', r.status === 422 && r.body.includes('Nimi peab olema ühel real.'), `${r.status}`);
  await check(t, 'No row and no .eml', rows(db).length === 0 && outbox(outboxDir).length === 0);
});

test('Registration: seats and publication come from the database', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  db.prepare("UPDATE expeditions SET published = 0 WHERE slug = 'frami-vain'").run();
  let r = await c.req(URL, { method: 'POST', form: { ...VALID, ekspeditsioon: 'frami-vain', _csrf: token } });
  await check(t, 'Unpublished expedition -> 422 "Vali ekspeditsioon."', r.status === 422 && r.body.includes('<a href="#r-ekspeditsioon">Vali ekspeditsioon.</a>'), `${r.status}`);
  r = await c.req(URL, { method: 'POST', form: { ...VALID, ekspeditsioon: 'ei-ole-sellist', _csrf: token } });
  await check(t, 'Unknown expedition -> 422', r.status === 422, `${r.status}`);
  db.prepare("UPDATE expeditions SET seats_free = 0 WHERE slug = 'kermadeci-suvik'").run();
  r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  await check(t, 'Sold out -> 409 with copy-et.md\'s "full" text', r.status === 409 &&
    r.body.includes('Sellele ekspeditsioonile enam vabu kohti pole. Vali mõni teine või kirjuta meile ootenimekirja jaoks.'), `${r.status}`);
  r = await c.req(URL, { method: 'POST', form: { ...VALID, ekspeditsioon: 'hawaii-sugavrifid', osalejad: '4', _csrf: token } });
  db.prepare("UPDATE expeditions SET seats_free = 1 WHERE slug = 'mustad-suitsetajad'").run();
  r = await c.req(URL, { method: 'POST', form: { ...VALID, ekspeditsioon: 'mustad-suitsetajad', osalejad: '2', email: 'teine@example.com', _csrf: token } });
  await check(t, '2 participants for 1 free seat -> 409 "…vabu kohti ainult 1."', r.status === 409 && r.body.includes('Sellel ekspeditsioonil on vabu kohti ainult 1.'), `${r.status}`);
  await check(t, 'Only the valid hawaii booking (4 of 4 seats) is stored; refused ones changed nothing',
    rows(db).length === 1 && seats(db, 'hawaii-sugavrifid') === 0 && seats(db, 'mustad-suitsetajad') === 1 && seats(db, 'kermadeci-suvik') === 0 && outbox(outboxDir).length === 2,
    `${rows(db).length} rows`);
});

test('Registration: two simultaneous requests for the last seat -> exactly one booked', async (t) => {
  const { base, db } = await startTestApp(t);
  db.prepare("UPDATE expeditions SET seats_free = 1 WHERE slug = 'kermadeci-suvik'").run();
  const a = await formPage(base);
  const b = await formPage(base);
  const [ra, rb] = await Promise.all([
    a.c.req(URL, { method: 'POST', form: { ...VALID, osalejad: '1', nimi: 'Esimene Osaleja', email: 'a@example.com', _csrf: a.token } }),
    b.c.req(URL, { method: 'POST', form: { ...VALID, osalejad: '1', nimi: 'Teine Osaleja', email: 'b@example.com', _csrf: b.token } }),
  ]);
  const statuses = [ra.status, rb.status].sort();
  const refused = ra.status === 409 ? ra : rb;
  await check(t, 'One 303 (booked) and one 409', statuses[0] === 303 && statuses[1] === 409, statuses.join(','));
  await check(t, 'The refused one shows the "full" text', refused.body.includes('Sellele ekspeditsioonile enam vabu kohti pole.'));
  await check(t, 'Exactly 1 row and 0 seats left', rows(db).length === 1 && seats(db) === 0, `${rows(db).length} rows, ${seats(db)} seats`);
});

test('Registration: the same submission twice within 10 min books once', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  await check(t, 'Second POST -> 303 like a success', r.status === 303, `${r.status}`);
  r = await c.req('/registreerimine/');
  await check(t, 'It shows the success text', r.body.includes('Aitäh, Mari Maasikas. Registreerimine on vastu võetud: 2 kohta'));
  await check(t, 'It promises no confirmation, because a repeat sends none', !r.body.includes('Kinnituse saadame') && r.body.includes('Kuna see on õppetöö leht, päris kinnitust ega arvet ei tule.'));
  await check(t, '1 row, seats down by 2 only, 2 mails only', rows(db).length === 1 && seats(db) === 1 && outbox(outboxDir).length === 2,
    `${rows(db).length} rows, ${seats(db)} seats, ${outbox(outboxDir).length} mails`);
});

test('Registration: sent again with corrected details -> the same booking gets them, the centre is told', async (t) => {
  const sent = [];
  const { base, db } = await startTestApp(t, { mailer: { kind: 'test', to: MAIL_TO, send: async (m) => { sent.push(m); } } });
  const { c, token } = await formPage(base);
  const post = (over = {}) => c.req(URL, { method: 'POST', form: { ...VALID, ...over, _csrf: token } });
  await post();
  const [first] = rows(db);
  // The price goes up in between: the booking keeps the price it was made with.
  db.prepare("UPDATE expeditions SET price_eur = 9000 WHERE slug = 'kermadeci-suvik'").run();
  await post({ telefon: '+372 5555 0002', kogemus: 'kogenud', markus: 'Vegan.' });
  const [fixed] = rows(db);
  await check(t, 'New phone, experience and notes are stored', fixed.phone === '+372 5555 0002' && fixed.experience === 'kogenud' && fixed.notes === 'Vegan.', JSON.stringify(fixed));
  const rest = ({ phone, experience, notes, ...r }) => JSON.stringify(r);
  await check(t, 'Everything else in the row is as before, one row, seats taken once', rest(fixed) === rest(first) && rows(db).length === 1 && seats(db) === 1, `${rows(db).length} rows, ${seats(db)} seats`);
  const last = sent.at(-1);
  await check(t, 'One more mail: the notice to the centre, same number, new details, booked price', sent.length === 3 && !last.to && last.text.startsWith('Uus registreerimine (nr 1).') &&
    last.text.includes('Telefon: +372 5555 0002') && last.text.includes('Vegan.') && last.text.includes('Kokku: 16\u00A0800\u00A0€'), `${sent.length} mails; ${last.text}`);
  await post({ email: 'MARI@example.com', telefon: '+372 5555 0002', kogemus: 'kogenud', markus: 'Vegan.' });
  await check(t, 'The corrected one again, unchanged: no more mail', sent.length === 3 && rows(db).length === 1, `${sent.length} mails`);
  await post({ telefon: '+372 5555 0002', kogemus: 'kogenud', markus: '' });
  await check(t, 'Notes taken out again: empty in the row', rows(db)[0].notes === null, rows(db)[0].notes);
});

test('Registration: only the same person\'s booking of the last 10 minutes is corrected', async (t) => {
  const { base, db } = await startTestApp(t);
  const { c, token } = await formPage(base);
  const post = (over = {}) => c.req(URL, { method: 'POST', form: { ...VALID, ekspeditsioon: 'porcupine-suvatasandik', osalejad: '1', ...over, _csrf: token } });
  await post();
  await post({ email: 'teine@example.com', markus: 'Teine inimene.' });
  await post({ ekspeditsioon: 'great-meteor', markus: 'Teine reis.' });
  await check(t, 'Another e-mail and another expedition are own bookings, the first keeps its notes', rows(db).map((r) => r.notes).join('|') === 'Taimetoitlane.|Teine inimene.|Teine reis.', rows(db).map((r) => r.notes).join('|'));
  db.prepare("UPDATE registrations SET created_at = datetime('now', '-11 minutes') WHERE id = 1").run();
  await post({ markus: 'Hiljem.' });
  await check(t, 'After 10 minutes it is a new booking', rows(db).length === 4 && rows(db)[0].notes === 'Taimetoitlane.' && rows(db)[3].notes === 'Hiljem.', `${rows(db).length} rows`);
});

test('Registration: mail failure keeps the booking and says that the mail was not sent', async (t) => {
  const failing = { send: async () => { throw new Error('SMTP down (test)'); }, kind: 'test', to: MAIL_TO };
  const { base, db } = await startTestApp(t, { mailer: failing });
  const { c, token } = await formPage(base);
  const logged = [];
  const orig = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  let r;
  try {
    r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  } finally {
    console.error = orig;
  }
  await check(t, 'POST -> 303 (the booking is stored)', r.status === 303, `${r.status}`);
  await check(t, 'Row stored and seats taken', rows(db).length === 1 && seats(db) === 1);
  r = await c.req('/registreerimine/');
  await check(t, 'Success text without the promised mail + the "not sent" note, no stack trace',
    r.body.includes('Registreerimine on vastu võetud') && r.body.includes('Kinnituskirja saatmine ebaõnnestus. Sinu andmed on salvestatud ja vormi pole vaja uuesti saata.') && !r.body.includes('Kinnituse saadame') && !/at .*\.js:\d+/.test(r.body));
  await check(t, 'The log names the registration id', logged.some((l) => /Registration mail \d+ not sent: SMTP down/.test(l)), logged.join('|'));
});

test('Registration: sent again after the confirmation failed -> no confirmation is promised', async (t) => {
  let down = true;
  const sent = [];
  const mailer = { kind: 'test', to: MAIL_TO, send: async (m) => { if (down) throw new Error('SMTP down (test)'); sent.push(m); } };
  const { base, db } = await startTestApp(t, { mailer });
  const { c, token } = await formPage(base);
  const orig = console.error;
  console.error = () => {};
  try { await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } }); } finally { console.error = orig; }
  await c.req('/registreerimine/'); // the first result, with the "not sent" note
  down = false;
  await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  const { body } = await c.req('/registreerimine/');
  await check(t, 'Success text without "Kinnituse saadame"', body.includes('Aitäh, Mari Maasikas. Registreerimine on vastu võetud: 2 kohta') && !body.includes('Kinnituse saadame'), body.match(/Aitäh, Mari[^<]*/)?.[0]);
  await check(t, 'Still one booking, and no mail for the repeat', rows(db).length === 1 && seats(db) === 1 && sent.length === 0, `${rows(db).length} rows, ${sent.length} mails`);
});

test('Registration: honeypot -> fake success, nothing stored or mailed', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req(URL, { method: 'POST', form: { ...VALID, veebileht: 'http://spam.example', _csrf: token } });
  await check(t, 'POST -> 303 to the page', r.status === 303 && r.location === '/registreerimine/#ekspeditsioon', `${r.status}`);
  r = await c.req(r.location.split('#')[0]);
  await check(t, 'Following the redirect shows a success text and the form hidden', r.body.includes('Aitäh. Registreerimine on vastu võetud.') &&
    /<form class="form" id="registreerimisvorm"[^>]* hidden>/.test(r.body));
  await check(t, 'No row, no mail, seats unchanged', rows(db).length === 0 && outbox(outboxDir).length === 0 && seats(db) === 3);
});

test('Registration + donation: rate limit per IP -> 429, nothing stored', async (t) => {
  const { base, db } = await startTestApp(t, { formLimit: 3 });
  const { c, token } = await formPage(base);
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await c.req(URL, { method: 'POST', form: { ...VALID, nimi: '', _csrf: token } })).status);
  const r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  await check(t, '3 x 422, then 429', statuses.join(',') === '422,422,422,429', statuses.join(','));
  await check(t, 'A valid POST over the limit -> 429 with the message, values kept, no row', r.status === 429 &&
    r.body.includes('Liiga palju katseid lühikese aja jooksul.') && r.body.includes('value="Mari Maasikas"') && rows(db).length === 0, `${r.status}`);
});

// The price summary aside (data-reg-summary) belongs to the form: shown with the form, hidden with it after a success.
const summaryAside = (html) => html.match(/<aside([^>]*)aria-labelledby="kokkuvote-title"[^>]*>/)?.[1];
const asideShown = (html) => { const a = summaryAside(html); return a !== undefined && !/\bhidden\b/.test(a) && a.includes('class="side-panel side-panel--sticky"'); };
const asideHidden = (html) => { const a = summaryAside(html); return a !== undefined && /\bhidden\b/.test(a) && !a.includes('side-panel'); };

test('Registration: the price summary panel shows with the form and is hidden after a success', async (t) => {
  const { base } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req('/registreerimine/');
  await check(t, 'Form page: summary aside shown (side-panel, not hidden), its fields in the page', asideShown(r.body) && r.body.includes('data-reg-summary'), summaryAside(r.body));
  r = await c.req(URL, { method: 'POST', form: { ...VALID, osalejad: '9', _csrf: token } });
  await check(t, 'Error page (422): summary aside still shown', r.status === 422 && asideShown(r.body), `${r.status} ${summaryAside(r.body)}`);
  r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  r = await c.req('/registreerimine/');
  await check(t, 'Success page: summary aside hidden (no side-panel class, which would override [hidden]); dl kept for the M3 script',
    r.body.includes('Registreerimine on vastu võetud') && asideHidden(r.body) && r.body.includes('data-reg-summary'), summaryAside(r.body));
});

test('Registration: the SQL seat guard alone refuses more seats than are free (pre-checks bypassed)', async (t) => {
  const { db } = await startTestApp(t);
  const exp = db.prepare("SELECT id, seats_free FROM expeditions WHERE slug = 'kermadeci-suvik'").get();
  const take = db.prepare(TAKE_SEATS_SQL);
  // Runs the booking's UPDATE directly, without book()'s sold-out / too-many checks in front of it.
  const run = (n) => { try { return take.run({ id: exp.id, n }).changes; } catch (e) { return `threw ${e.code}`; } };
  const left = () => db.prepare('SELECT seats_free AS n FROM expeditions WHERE id = ?').get(exp.id).n;
  const tooMany = run(exp.seats_free + 1);
  await check(t, `${exp.seats_free + 1} seats when ${exp.seats_free} are free -> 0 rows changed (refused by the WHERE guard, no error), seats unchanged`,
    exp.seats_free === 3 && tooMany === 0 && left() === 3, `changes ${tooMany}, seats ${left()}`);
  const exact = run(3);
  await check(t, 'Exactly the free seats -> 1 row changed, 0 left', exact === 1 && left() === 0, `changes ${exact}, seats ${left()}`);
  const more = run(1);
  await check(t, 'One more at 0 free -> 0 rows changed, still 0', more === 0 && left() === 0, `changes ${more}, seats ${left()}`);
});
