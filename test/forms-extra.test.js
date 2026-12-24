// M4-3c fixes from the M4-3b review: contact duplicate check, 413 for a too-large body, SMTP `secure` on port 465.
import { test } from 'node:test';
import fs from 'node:fs';
import { startTestApp, client, tokenOf, check } from './helpers.js';
import { createMailer } from '../src/lib/mailer.js';

const CONTACT = { nimi: 'Mari Maasikas', email: 'mari@example.com', teema: 'uldine', ekspeditsioon: '', sonum: 'Kas Kermadeci reisile saab ka ilma kogemuseta?', nousolek: 'jah' };
const outbox = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.eml')) : []);

test('Contact: the same e-mail + message twice within 10 min is stored and mailed once', async (t) => {
  const { base, db, outboxDir } = await startTestApp(t);
  const c = client(base);
  const token = tokenOf((await c.req('/kontakt/')).body);
  await c.req('/kontakt/', { method: 'POST', form: { ...CONTACT, _csrf: token } });
  let r = await c.req('/kontakt/', { method: 'POST', form: { ...CONTACT, email: 'MARI@example.com', _csrf: token } });
  await check(t, 'Second POST -> 303', r.status === 303, `${r.status}`);
  r = await c.req('/kontakt/');
  await check(t, 'It shows the normal success text', r.body.includes('Aitäh, Mari Maasikas. Sõnum on kätte saadud'));
  const n = db.prepare('SELECT COUNT(*) AS n FROM contact_messages').get().n;
  await check(t, '1 row and 1 mail', n === 1 && outbox(outboxDir).length === 1, `${n} rows, ${outbox(outboxDir).length} mails`);
  await c.req('/kontakt/', { method: 'POST', form: { ...CONTACT, sonum: 'Teine, erinev küsimus kohtade kohta.', _csrf: token } });
  await check(t, 'A different message is stored (2 rows)', db.prepare('SELECT COUNT(*) AS n FROM contact_messages').get().n === 2);
  db.prepare("UPDATE contact_messages SET created_at = datetime('now', '-11 minutes')").run();
  await c.req('/kontakt/', { method: 'POST', form: { ...CONTACT, _csrf: token } });
  await check(t, 'The same message after 11 minutes is stored again (3 rows)', db.prepare('SELECT COUNT(*) AS n FROM contact_messages').get().n === 3);
});

test('A form body over 100 kb -> 413 page, no stack trace, nothing stored', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  const token = tokenOf((await c.req('/registreerimine/')).body);
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    for (const p of ['/kontakt/', '/registreerimine/ekspeditsioon', '/registreerimine/annetus']) {
      const r = await c.req(p, { method: 'POST', form: { _csrf: token, sonum: 'x'.repeat(110 * 1024) } });
      await check(t, `POST ${p} with 110 kb -> 413 "Vormis on liiga palju teksti"`, r.status === 413 && r.body.includes('Vormis on liiga palju teksti.') && !/at .*\.js:\d+/.test(r.body), `${r.status}`);
    }
  } finally {
    console.error = orig;
  }
  await check(t, 'Nothing logged as an error (handled, not a crash)', errors.length === 0, errors.join('|'));
  const n = db.prepare('SELECT (SELECT COUNT(*) FROM contact_messages) + (SELECT COUNT(*) FROM registrations) + (SELECT COUNT(*) FROM donations) AS n').get().n;
  await check(t, 'No rows', n === 0);
});

test('SMTP transport: secure (TLS) on port 465 only', async (t) => {
  const smtp = (port) => createMailer({ smtp: { host: 'smtp.invalid', port }, outboxDir: 'unused', from: 'a@b.ee', to: 'c@d.ee' }).transport.options;
  await check(t, 'Port 465 -> secure: true', smtp(465).secure === true, JSON.stringify(smtp(465)));
  await check(t, 'Port 587 -> secure: false (STARTTLS)', smtp(587).secure === false);
});
