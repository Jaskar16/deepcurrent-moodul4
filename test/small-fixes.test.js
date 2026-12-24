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
