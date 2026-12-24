// The approved wording (2026-12-23) in the places other tests don't read word for word: mails and admin pages.
import { test } from 'node:test';
import { startTestApp, client, tokenOf, check, login, MAIL_TO } from './helpers.js';

const REG = { ekspeditsioon: 'kermadeci-suvik', osalejad: '1', nimi: 'Mari Maasikas', email: 'mari@example.com', telefon: '', kogemus: 'algaja', markus: '', vanus: 'jah', nousolek: 'jah' };
const DON = { summa: '60', muu_summa: '', sagedus: 'uhekordne', nimi: '', email: 'jaan@example.com', sonum: '', nousolek: 'jah' };

test('Mails: approved greeting, first and last line', async (t) => {
  const sent = [];
  const { base } = await startTestApp(t, { mailer: { send: async (m) => { sent.push(m); }, kind: 'test', to: MAIL_TO } });
  const c = client(base);
  const _csrf = tokenOf((await c.req('/registreerimine/')).body);
  await c.req('/registreerimine/ekspeditsioon', { method: 'POST', form: { ...REG, _csrf } });
  await c.req('/registreerimine/annetus', { method: 'POST', form: { ...DON, _csrf } });
  await c.req('/registreerimine/annetus', { method: 'POST', form: { ...DON, sagedus: 'igakuine', nimi: 'Jaan Tamm', _csrf } });
  await check(t, '4 mails', sent.length === 4, `${sent.length}`);
  const [reg, , don, monthly] = sent.map((m) => m.text.split('\n'));
  await check(t, 'Registration', reg[0] === 'Tere, Mari Maasikas' && reg[2] === 'Registreerimine on vastu võetud (nr 1).' &&
    reg.at(-1) === 'See on õppetöö jaoks tehtud leht: sind ei ole päriselt ekspeditsioonile registreeritud ja arvet ei tule.', reg.join('|'));
  await check(t, 'Donation without a name', don[0] === 'Tere' && don[2] === 'Aitäh. Sinu 60 € annetus on kirja pandud (nr 1).' &&
    don.at(-1) === 'See on õppetöö jaoks tehtud leht: raha ei liigu ja makseid ei tehta.', don.join('|'));
  await check(t, 'Monthly donation with a name', monthly[0] === 'Tere, Jaan Tamm' && monthly[2] === 'Aitäh. Sinu igakuine 60 € annetus on kirja pandud (nr 2).', monthly.join('|'));
  await check(t, 'No exclamation marks', sent.every((m) => !`${m.subject}${m.text}`.includes('!')));
});

test('Admin: approved sentences, counts that read right with 1, Estonian closing quotes', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  const _csrf = tokenOf((await c.req('/registreerimine/')).body);
  await c.req('/registreerimine/ekspeditsioon', { method: 'POST', form: { ...REG, _csrf } });
  await login(c);
  const id = (slug) => db.prepare('SELECT id FROM expeditions WHERE slug = ?').get(slug).id;
  const pages = {
    '/admin': ['Ekspeditsioone andmebaasis: 6.'],
    '/admin/messages': ['Sõnumeid andmebaasis: 0. Uuemad on eespool.'],
    '/admin/registrations': ['Registreerimisi andmebaasis: 1. Uuemad on eespool.'],
    '/admin/donations': ['Annetusi andmebaasis: 0. Uuemad on eespool.'],
    '/admin/expeditions/new': ['Kestus päevades <small>(algus- ja lõpupäev kaasa arvatud)</small>', 'Avalehel „Uusimad ekspeditsioonid“', 'Avalehe slaideris „Populaarsed“'],
    [`/admin/expeditions/${id('hawaii-sugavrifid')}/edit`]: ['Esimene pilt läheb kaardile ja on detaillehe karussellis kõige ees. Järjekorda muudad nooltega.'],
    [`/admin/expeditions/${id('hawaii-sugavrifid')}/delete`]: ['Kas kustutada see ekspeditsioon?', 'Kustutatakse ekspeditsioon ja selle pildid (3). Seda ei saa tagasi võtta.'],
    [`/admin/expeditions/${id('kermadeci-suvik')}/delete`]: ['Seda ekspeditsiooni ei saa kustutada, sest sellel on registreerimisi (1).', 'kui eemaldad muutmise lehel linnukese „Avaldatud“.'],
  };
  for (const [p, texts] of Object.entries(pages)) {
    const { body } = await c.req(p);
    await check(t, p, texts.every((x) => body.includes(x)) && !body.includes('”'), texts.filter((x) => !body.includes(x)).join('|'));
  }
  const form = { _csrf: tokenOf((await c.req('/admin/expeditions/new')).body), name: 'ab', coordinates: 'x'.repeat(81), start_date: '2027-05-01', end_date: '2027-05-01', duration_days: '3', short_description: 'x'.repeat(301) };
  const { body } = await c.req('/admin/expeditions', { method: 'POST', form });
  for (const x of ['Nimi peab olema vähemalt 3 märki pikk.', 'Koordinaadid võivad olla kuni 80 märki.', 'Lühikirjeldus võib olla kuni 300 märki.', 'Kestus peab vastama kuupäevadele (päevi: 1).']) {
    await check(t, `Form error: ${x}`, body.includes(x));
  }
});
