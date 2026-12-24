// Regression tests for four small bugs: the two registration mails, empty fields on the detail page,
// Estonian time in the admin lists, and the way back from the error page.
import { test } from 'node:test';
import { startTestApp, client, tokenOf, check, login, MAIL_TO } from './helpers.js';

const REG = { ekspeditsioon: 'kermadeci-suvik', osalejad: '1', nimi: 'Mari Maasikas', email: 'mari@example.com', telefon: '', kogemus: 'algaja', markus: '', vanus: 'jah', nousolek: 'jah' };

// Registers once with a mailer that fails for one of the two mails. The participant's mail has "to", the centre's has not.
async function registerWith(t, fails) {
  const sent = [];
  const { base } = await startTestApp(t, { mailer: { kind: 'test', to: MAIL_TO, send: async (m) => { if (fails(m)) throw new Error('SMTP down (test)'); sent.push(m); } } });
  const c = client(base);
  const _csrf = tokenOf((await c.req('/registreerimine/')).body);
  const logged = [];
  const orig = console.error;
  console.error = (...a) => logged.push(a.join(' '));
  try { await c.req('/registreerimine/ekspeditsioon', { method: 'POST', form: { ...REG, _csrf } }); } finally { console.error = orig; }
  return { body: (await c.req('/registreerimine/')).body, sent, logged };
}

test('Registration: only the mail to the centre fails -> the participant is not told that theirs failed', async (t) => {
  const { body, sent, logged } = await registerWith(t, (m) => !m.to);
  await check(t, 'The participant got the confirmation', sent.length === 1 && sent[0].to.address === REG.email);
  await check(t, 'Normal success text, no "not sent" note', body.includes('Kinnituse saadame aadressile mari@example.com.') && !body.includes('Kinnituskirja saatmine ebaõnnestus'));
  await check(t, 'The failure is in the server log', logged.some((l) => /Registration mail 1 to the centre not sent/.test(l)), logged.join('|'));
});

test('Registration: only the participant\'s mail fails -> note shown, the centre still gets its mail', async (t) => {
  const { body, sent } = await registerWith(t, (m) => Boolean(m.to));
  await check(t, 'The centre got its mail', sent.length === 1 && sent[0].subject.startsWith('Uus registreerimine:'), `${sent.length}`);
  await check(t, 'The note is shown and no confirmation is promised', body.includes('Kinnituskirja saatmine ebaõnnestus.') && !body.includes('Kinnituse saadame'));
});

test('Detail page: a row without a value is left out', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  let { body } = await c.req('/ekspeditsioonid/frami-vain/');
  await check(t, 'With values both rows are there', body.includes('<dt>Koordinaadid</dt><dd>79°00′ N, 4°20′ E</dd>') && /<dt>Raskusaste<\/dt><dd>\S/.test(body));
  db.prepare("UPDATE expeditions SET coordinates = NULL, difficulty = NULL WHERE slug = 'frami-vain'").run();
  ({ body } = await c.req('/ekspeditsioonid/frami-vain/'));
  await check(t, 'Without them neither row, and no empty value', !body.includes('Koordinaadid') && !body.includes('Raskusaste') && !/<dd>\s*<\/dd>/.test(body) && body.includes('<dt>Vabu kohti</dt>'));
});

test('A one-day trip says "1 päev", every other length "päeva"', async (t) => {
  const { base, db } = await startTestApp(t);
  db.prepare("UPDATE expeditions SET duration_days = 1, end_date = start_date WHERE slug = 'frami-vain'").run();
  const c = client(base);
  await login(c);
  const lengths = (html) => [...html.replace(/&nbsp;/g, ' ').matchAll(/(?:<dt>Kestus<\/dt><dd>|<td>)(?:<span class="num">)?(\d+)(?:<\/span>)? (päeva?)(?=<)/g)].map((m) => `${m[1]} ${m[2]}`);
  for (const p of ['/', '/ekspeditsioonid/?q=Frami', '/ekspeditsioonid/frami-vain/', '/ekspeditsioonid/kermadeci-suvik/', '/admin']) {
    const found = lengths((await c.req(p)).body);
    const right = found.every((x) => (x.startsWith('1 ') ? x === '1 päev' : x.endsWith(' päeva')));
    await check(t, `${p}: the right word after every length`, found.length > 0 && right && (p.includes('kermadeci') || found.includes('1 päev')), found.join(', '));
  }
});

test('Admin lists show Estonian time, in winter and in summer', async (t) => {
  const { base, db } = await startTestApp(t);
  const exp = db.prepare('SELECT id FROM expeditions LIMIT 1').get().id;
  // 22:30 UTC on 14 January is 00:30 on the 15th in Estonia (UTC+2); 21:05 UTC on 1 July is 00:05 on the 2nd (UTC+3).
  for (const at of ['2027-01-14 22:30:00', '2027-07-01 21:05:00']) {
    db.prepare("INSERT INTO contact_messages (name, email, topic, message, consent, created_at) VALUES ('A', 'a@example.com', 'uldine', 'Sõnum on siin.', 1, ?)").run(at);
    db.prepare("INSERT INTO registrations (expedition_id, participants, name, email, experience, adult, consent, total_eur, created_at) VALUES (?, 1, 'A', 'a@example.com', 'algaja', 1, 1, 100, ?)").run(exp, at);
    db.prepare("INSERT INTO donations (amount_cents, frequency, email, consent, created_at) VALUES (500, 'once', 'a@example.com', 1, ?)").run(at);
  }
  const c = client(base);
  await login(c);
  for (const p of ['/admin/messages', '/admin/registrations', '/admin/donations']) {
    const { body } = await c.req(p);
    await check(t, `${p}: 15.1.2027 00.30 and 2.7.2027 00.05`, body.includes('15.1.2027 00.30') && body.includes('2.7.2027 00.05'), body.match(/<td>[^<]*2027[^<]*/g)?.join('|'));
  }
});

test('Error page: a link back to the site', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  const link = '<a href="/">Avaleht</a>';
  let r = await c.req('/kontakt/', { method: 'POST', form: { nimi: 'Mari' } });
  await check(t, '403 page', r.status === 403 && r.body.includes(link), `${r.status}`);
  r = await c.req('/ekspeditsioonid/%E0%A4%A/');
  await check(t, '400 page', r.status === 400 && r.body.includes(link), `${r.status}`);
  db.close();
  const orig = console.error;
  console.error = () => {};
  try { r = await c.req('/kontakt/'); } finally { console.error = orig; }
  await check(t, '500 page', r.status === 500 && r.body.includes(link), `${r.status}`);
});
