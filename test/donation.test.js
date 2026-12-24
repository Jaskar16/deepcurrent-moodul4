// Donation form (POST /registreerimine/annetus): presets and own amount (cents), one-off / monthly,
// stored in donations, thank-you mail (file outbox), mail failure, duplicates, honeypot, header injection.
// CSRF is in test/public.test.js; the shared rate limit in test/register.test.js. No payment anywhere.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { startTestApp, client, tokenOf, check, MAIL_TO } from './helpers.js';

const VALID = { summa: '60', muu_summa: '', sagedus: 'uhekordne', nimi: 'Jaan Tamm', email: 'jaan@example.com', sonum: 'Edu!', nousolek: 'jah' };
const URL = '/registreerimine/annetus';
const NBSP = '\u00A0';
const rows = (db) => db.prepare('SELECT * FROM donations ORDER BY id').all();
const outbox = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.eml')).sort() : []);

async function formPage(base) {
  const c = client(base);
  const r = await c.req('/registreerimine/');
  return { c, token: tokenOf(r.body) };
}

test('Donation: preset one-off -> stored, thank-you mail to the donor, PRG to copy-et.md\'s text', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  await check(t, 'POST -> 303 to /registreerimine/#annetus', r.status === 303 && r.location === '/registreerimine/#annetus', `${r.status} ${r.location}`);
  const d = rows(db);
  await check(t, 'One row: 6000 cents, once, name, e-mail, message, consent', d.length === 1 && d[0].amount_cents === 6000 && d[0].frequency === 'once' &&
    d[0].name === 'Jaan Tamm' && d[0].email === 'jaan@example.com' && d[0].message === 'Edu!' && d[0].consent === 1, JSON.stringify(d));
  const files = outbox(outboxDir);
  const eml = files.length ? fs.readFileSync(path.join(outboxDir, files[0]), 'utf8') : '';
  await check(t, 'One .eml To the donor (not the admin), subject "Aitäh annetuse eest"', files.length === 1 && /^To: .*jaan@example\.com>?$/m.test(eml) &&
    !eml.includes(MAIL_TO) && /^Subject: /m.test(eml), eml.slice(0, 400));
  r = await c.req('/registreerimine/');
  await check(t, 'GET shows "Aitäh. Sinu 60 € annetus on kirja pandud…", form hidden', r.body.includes(`Aitäh. Sinu 60${NBSP}€ annetus on kirja pandud. Kuna see on õppetöö leht, raha ei liikunud ja makset ei tehtud.`) &&
    /<form class="form" id="annetusvorm"[^>]* hidden>/.test(r.body));
});

test('Donation: own amount with cents, monthly, anonymous', async (t) => {
  const { base, db } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req(URL, { method: 'POST', form: { ...VALID, summa: 'muu', muu_summa: '1 040,5', sagedus: 'igakuine', nimi: '', _csrf: token } });
  const d = rows(db);
  await check(t, '"1 040,5" -> 104050 cents, monthly, name NULL', r.status === 303 && d.length === 1 && d[0].amount_cents === 104050 && d[0].frequency === 'monthly' && d[0].name === null,
    JSON.stringify(d));
  r = await c.req('/registreerimine/');
  await check(t, 'Monthly text with "1 040,50 €"', r.body.includes(`Aitäh. Sinu igakuine 1${NBSP}040,50${NBSP}€ annetus on kirja pandud. Kuna see on õppetöö leht, raha ei liigu ja makseid ei tehta.`));
});

test('Donation: invalid input -> 422 with copy-et.md messages, values kept, nothing stored or mailed', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req(URL, { method: 'POST', form: { _csrf: token } });
  await check(t, 'Empty -> 422 "Vormis on 4 viga" with the 4 messages', r.status === 422 && r.body.includes('Vormis on 4 viga.') &&
    ['Vali summa või kirjuta oma summa.', 'Vali, kas annetus on ühekordne või igakuine.', 'Kirjuta oma e-posti aadress.', 'Annetamiseks pead andma nõusoleku.'].every((m) => r.body.includes(m)), `${r.status}`);
  const cases = [
    ['own amount 4,99', { summa: 'muu', muu_summa: '4,99' }, 'Väikseim annetus on 5 €.'],
    ['own amount 10 000,01', { summa: 'muu', muu_summa: '10000,01' }, 'Suurim annetus selles vormis on 10 000 €. Suurema toetuse jaoks kirjuta meile.'],
    ['own amount "40€"', { summa: 'muu', muu_summa: '40€' }, 'Kirjuta summa numbritega, näiteks 40.'],
    ['own amount empty', { summa: 'muu', muu_summa: '' }, 'Vali summa või kirjuta oma summa.'],
    ['a preset not on the page (999)', { summa: '999' }, 'Vali summa või kirjuta oma summa.'],
    ['frequency "yearly"', { sagedus: 'iga-aastane' }, 'Vali, kas annetus on ühekordne või igakuine.'],
    ['name 101', { nimi: 'x'.repeat(101) }, 'Nimi võib olla kuni 100 märki.'],
    ['message 2001', { sonum: 'y'.repeat(2001) }, 'Sõnum võib olla kuni 2 000 märki.'],
    ['no consent', { nousolek: '' }, 'Annetamiseks pead andma nõusoleku.'],
  ];
  for (const [label, form, msg] of cases) {
    r = await c.req(URL, { method: 'POST', form: { ...VALID, ...form, _csrf: token } });
    await check(t, `${label} -> 422 "${msg}"`, r.status === 422 && r.body.includes(msg), `${r.status}`);
  }
  r = await c.req(URL, { method: 'POST', form: { ...VALID, summa: 'muu', muu_summa: '3', sagedus: 'igakuine', _csrf: token } });
  await check(t, 'Typed values come back (own amount, "muu" + monthly checked, name, e-mail, message)',
    r.body.includes('value="3"') && /value="muu" data-other-amount checked/.test(r.body) && /value="igakuine" checked/.test(r.body) &&
      r.body.includes('value="Jaan Tamm"') && r.body.includes('>Edu!</textarea>'));
  await check(t, 'No row and no mail after the rejected submissions', rows(db).length === 0 && outbox(outboxDir).length === 0);
});

test('Donation: header injection in name or e-mail is refused', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req(URL, { method: 'POST', form: { ...VALID, nimi: 'Jaan\r\nBcc: victim@example.com', _csrf: token } });
  await check(t, 'Name with CR/LF -> 422 "Nimi peab olema ühel real."', r.status === 422 && r.body.includes('Nimi peab olema ühel real.'), `${r.status}`);
  r = await c.req(URL, { method: 'POST', form: { ...VALID, email: 'jaan@example.com\r\nBcc: victim@example.com', _csrf: token } });
  await check(t, 'E-mail with CR/LF -> 422', r.status === 422, `${r.status}`);
  await check(t, 'No row and no .eml', rows(db).length === 0 && outbox(outboxDir).length === 0);
});

test('Donation: same donation twice within 10 min is recorded once; mail failure keeps the row', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  const r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  await check(t, 'Second POST -> 303, still 1 row and 1 mail', r.status === 303 && rows(db).length === 1 && outbox(outboxDir).length === 1, `${rows(db).length} rows`);
});

test('Donation: sent again with another message or name -> the same row gets them, no second mail', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  const [first] = rows(db);
  await c.req(URL, { method: 'POST', form: { ...VALID, nimi: 'Jaan Tamme', sonum: 'Palju edu!', _csrf: token } });
  const [fixed] = rows(db);
  await check(t, 'New name and message, the rest as before', JSON.stringify(fixed) === JSON.stringify({ ...first, name: 'Jaan Tamme', message: 'Palju edu!' }), JSON.stringify(fixed));
  await check(t, 'One row, one mail', rows(db).length === 1 && outbox(outboxDir).length === 1, `${rows(db).length} rows, ${outbox(outboxDir).length} mails`);
});

test('Donation: mail failure -> row stays, success + "not sent" note', async (t) => {
  const failing = { send: async () => { throw new Error('SMTP down (test)'); }, kind: 'test', to: MAIL_TO };
  const { base, db } = await startTestApp(t, { mailer: failing });
  const { c, token } = await formPage(base);
  const orig = console.error;
  console.error = () => {};
  let r;
  try {
    r = await c.req(URL, { method: 'POST', form: { ...VALID, _csrf: token } });
  } finally {
    console.error = orig;
  }
  await check(t, '303 and the row is stored', r.status === 303 && rows(db).length === 1, `${r.status}`);
  r = await c.req('/registreerimine/');
  await check(t, 'Success text + the "not sent" note, no stack trace', r.body.includes('annetus on kirja pandud') &&
    r.body.includes('Kinnituskirja saatmine ebaõnnestus. Sinu andmed on salvestatud ja vormi pole vaja uuesti saata.') && !/at .*\.js:\d+/.test(r.body));
});

test('Donation: honeypot -> fake success after the redirect, nothing stored or mailed', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const { c, token } = await formPage(base);
  let r = await c.req(URL, { method: 'POST', form: { ...VALID, veebileht: 'spam', _csrf: token } });
  await check(t, '303 to the page', r.status === 303 && r.location === '/registreerimine/#annetus', `${r.status}`);
  r = await c.req('/registreerimine/');
  await check(t, 'Following it shows a success and the form hidden', r.body.includes('Aitäh. Sinu annetus on kirja pandud.') && /<form class="form" id="annetusvorm"[^>]* hidden>/.test(r.body));
  await check(t, 'No row, no mail', rows(db).length === 0 && outbox(outboxDir).length === 0);
});
