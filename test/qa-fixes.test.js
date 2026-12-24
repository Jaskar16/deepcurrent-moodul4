// M4-fix-B: the QA security pass bugs (BUG-01..04) and Codex's hardening notes. Each test() starts its own app + DB.
import { test } from 'node:test';
import { startTestApp, client, tokenOf, check, login, ADMIN } from './helpers.js';
import { schedule } from '../src/lib/public-data.js';
import { parseTrustProxy } from '../src/config.js';
import { validateExpedition } from '../src/validation.js';

// The schedule rows of the Home page: [date, event, place] per <tr>.
const scheduleRows = (html) => {
  const body = html.match(/<section[^>]*id="ajakava"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? '';
  return [...body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((m) => {
    const cell = (cls) => m[1].match(new RegExp(`class="schedule__${cls}[^"]*">([\\s\\S]*?)</td>`))?.[1].replace(/<[^>]+>/g, '');
    return [cell('date'), cell('event'), cell('place')].join(' | ');
  });
};
const FIXED = [
  '14.01.2027 | Avalik loeng: elu ilma päikesevalguseta | DeepCurrenti keskus, Tallinn',
  '28.01.2027 | Veebiseminar: kuidas ekspeditsioonil osaleda | Veebis',
  '11.02.2027 | Registreerimine 2027. aasta hooajale avaneb | Veebis',
  '04.03.2027 | Avatud labor: vaata süvamere proove mikroskoobi all | DeepCurrenti keskus, Tallinn',
];

test('Home "Ajakava": expedition rows come from the published expeditions (BUG-01)', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  // Fixed far-future dates, so the test does not depend on today's date.
  const setDate = db.prepare('UPDATE expeditions SET start_date = ?, end_date = ? WHERE slug = ?');
  const dates = { 'hawaii-sugavrifid': '2099-04-12', 'porcupine-suvatasandik': '2099-05-18', 'mustad-suitsetajad': '2099-06-08',
    'frami-vain': '2099-08-05', 'great-meteor': '2099-09-14', 'kermadeci-suvik': '2099-11-02' };
  for (const [slug, d] of Object.entries(dates)) setDate.run(d, d.replace(/-\d\d$/, '-28'), slug);

  let rows = scheduleRows((await c.req('/')).body);
  await check(t, 'Seed: 4 fixed rows + the next 2 expeditions, M3 place names, in date order', rows.join('\n') === [
    ...FIXED,
    '12.04.2099 | Ekspeditsioon „Hawaii sügavrifid“ algab | Au&#x27;au kanal, Hawaii',
    '18.05.2099 | Ekspeditsioon „Porcupine&#x27;i süvatasandik“ algab | Põhja-Atlant',
  ].join('\n'), rows.join('\n'));

  db.prepare("UPDATE expeditions SET name = 'Hawaii sügavrifid ja vulkaanid' WHERE slug = 'hawaii-sugavrifid'").run();
  rows = scheduleRows((await c.req('/')).body);
  await check(t, 'Rename: the row shows the new name', rows[4] === '12.04.2099 | Ekspeditsioon „Hawaii sügavrifid ja vulkaanid“ algab | Au&#x27;au kanal, Hawaii', rows[4]);

  db.prepare("UPDATE expeditions SET published = 0 WHERE slug = 'porcupine-suvatasandik'").run();
  const html = (await c.req('/')).body;
  rows = scheduleRows(html);
  await check(t, 'Unpublish: the row is gone, the next published one (ocean as place) takes its place, still 6 rows',
    rows.length === 6 && rows[5] === '08.06.2099 | Ekspeditsioon „Mustad suitsetajad Kesk-Atlandi seljakul“ algab | Atlandi ookean', rows.join('\n'));
  await check(t, 'Unpublish: the name is nowhere on Home', !html.includes('Porcupine&#x27;i süvatasandik') && !html.includes("Porcupine'i süvatasandik"));

  setDate.run('2099-02-01', '2099-02-10', 'great-meteor');
  rows = scheduleRows((await c.req('/')).body);
  await check(t, 'Re-date: an earlier expedition replaces a later one and keeps date order', rows.slice(4).join('\n') === [
    '01.02.2099 | Ekspeditsioon „Great Meteori veealune mägi“ algab | Atlandi ookean',
    '12.04.2099 | Ekspeditsioon „Hawaii sügavrifid ja vulkaanid“ algab | Au&#x27;au kanal, Hawaii',
  ].join('\n'), rows.join('\n'));
});

test('schedule(): interleaves by date, skips past expeditions, at most 2', async (t) => {
  const e = (id, slug, algus, nimi = slug, ookean = 'Atlandi ookean') => ({ id, slug, algus, nimi, ookean });
  const rows = schedule([e(1, 'a', '2027-02-01'), e(2, 'b', '2026-12-01'), e(3, 'c', '2027-03-04'), e(4, 'd', '2027-06-01')], '2027-01-01');
  await check(t, 'Order: fixed and expedition rows by date; same day = fixed row first; past (b) and 3rd (d) left out',
    rows.map((r) => r.iso + (r.clock ? '' : '*')).join() === '2027-01-14,2027-01-28,2027-02-01*,2027-02-11,2027-03-04,2027-03-04*', rows.map((r) => r.iso).join());
});

test('schedule(): "today" is the Estonian date, also on a server that runs in UTC', async (t) => {
  const tz = process.env.TZ;
  process.env.TZ = 'UTC';
  t.after(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; });
  await check(t, 'Set-up: this process runs in UTC', new Date(2027, 5, 1).getTimezoneOffset() === 0);
  const yesterday = { id: 1, slug: 'a', algus: '2027-04-12', nimi: 'A', ookean: 'O' };
  const today = { ...yesterday, id: 2, slug: 'b', algus: '2027-04-13' };
  const shownAt = (utc) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(utc) });
    try { return schedule([yesterday, today]).filter((r) => !r.clock).map((r) => r.iso).join(); } finally { t.mock.timers.reset(); }
  };
  const before = shownAt('2027-04-12T20:59:00Z');
  await check(t, '23:59 in Estonia on 12 April: both are upcoming', before === '2027-04-12,2027-04-13', before);
  const after = shownAt('2027-04-12T21:01:00Z');
  await check(t, '00:01 in Estonia on 13 April (still the 12th in UTC): the one of the 12th is over', after === '2027-04-13', after);
});

// Raw request: status + headers (the shared client hides headers).
async function raw(base, path, { method = 'GET', headers = {}, body } = {}) {
  const r = await fetch(base + path, { method, headers, body, redirect: 'manual' });
  return { status: r.status, cc: r.headers.get('cache-control'), body: await r.text(), cookie: r.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ') };
}
const STACK = /at .*\.js:\d+|URIError|PayloadTooLargeError|node_modules/;

test('Client errors keep their 4xx status, no stack (BUG-02, BUG-04)', async (t) => {
  const { base } = await startTestApp(t);
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    for (const p of ['/ekspeditsioonid/%E0%A4%A/', '/ekspeditsioonid/%ff/']) {
      const r = await raw(base, p);
      await check(t, `GET ${p} -> 400 "Vigane päring", no stack`, r.status === 400 && r.body.includes('Vigane päring') && !STACK.test(r.body), `${r.status}`);
    }
    const c = client(base);
    const token = tokenOf((await c.req('/kontakt/')).body);
    const many = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`p${i}`, '1']));
    const r = await c.req('/kontakt/', { method: 'POST', form: { _csrf: token, ...many } });
    await check(t, 'POST /kontakt/ with 5 000 fields -> 413 page, no stack', r.status === 413 && r.body.includes('Vormis on liiga palju teksti.') && !STACK.test(r.body), `${r.status}`);
  } finally {
    console.error = orig;
  }
  await check(t, 'Nothing logged as a server error', errors.length === 0, errors.join('|').slice(0, 200));
  const ok = await raw(base, '/ekspeditsioonid/hawaii-sugavrifid/');
  await check(t, 'A normal slug still works (200)', ok.status === 200);
});

test('Every /admin response is Cache-Control: no-store; public pages unchanged (BUG-03)', async (t) => {
  const { base } = await startTestApp(t);
  const c = client(base);
  const token = await login(c, ADMIN);
  const h = { cookie: c.cookie };
  const cases = [
    ['GET /admin/login (anonymous)', await raw(base, '/admin/login')],
    ['GET /admin (anonymous redirect)', await raw(base, '/admin')],
    ['GET /admin (dashboard)', await raw(base, '/admin', { headers: h })],
    ['GET /admin/expeditions/1/edit', await raw(base, '/admin/expeditions/1/edit', { headers: h })],
    ['GET /admin/nope (404)', await raw(base, '/admin/nope', { headers: h })],
    ['POST /admin/expeditions/1 without token (403)', await raw(base, '/admin/expeditions/1', { method: 'POST', headers: { ...h, 'content-type': 'application/x-www-form-urlencoded' }, body: 'name=x' })],
    ['POST /admin/expeditions/1 over 100 kb (413)', await raw(base, '/admin/expeditions/1', { method: 'POST', headers: { ...h, 'content-type': 'application/x-www-form-urlencoded' }, body: `_csrf=${token}&description=${'x'.repeat(110 * 1024)}` })],
  ];
  for (const [name, r] of cases) await check(t, `${name}: ${r.status}, no-store`, r.cc === 'no-store', `${r.status} ${r.cc}`);
  const statuses = cases.map(([, r]) => r.status).join();
  await check(t, 'The cases really cover 200, 303, 404, 403, 413', statuses === '200,303,200,200,404,403,413', statuses);
  for (const p of ['/', '/ekspeditsioonid/', '/kontakt/']) {
    const r = await raw(base, p);
    await check(t, `${p}: no no-store (public pages unchanged)`, r.status === 200 && !/no-store/.test(r.cc ?? ''), `${r.cc}`);
  }
});

test('Expedition name must be one line: CR, LF, U+2028, U+2029, U+0085 refused (Codex)', async (t) => {
  for (const [label, ch] of [['CR', '\r'], ['LF', '\n'], ['CRLF', '\r\n'], ['U+2028', '\u2028'], ['U+2029', '\u2029'], ['U+0085', '\u0085']]) {
    const { errors } = validateExpedition({ name: `Hawaii${ch}Bcc: x@evil.example` });
    await check(t, `${label} inside the name -> "Nimi peab olema ühel real."`, errors?.name === 'Nimi peab olema ühel real.', errors?.name);
  }
  const { errors } = validateExpedition({ name: 'Hawaii sügavrifid' });
  await check(t, 'A one-line name has no name error (the check can pass)', !errors?.name, errors?.name);
});

test('TRUST_PROXY: parsed for Express; off by default, so X-Forwarded-For cannot dodge the login limit (Codex)', async (t) => {
  const parsed = ['', '  ', '1', '2', 'true', 'false', '10.0.0.0/8', 'loopback, 10.0.0.1'].map((v) => JSON.stringify(parseTrustProxy(v)));
  await check(t, 'parseTrustProxy: "" -> off, "1" -> 1, numbers, booleans, other strings as given',
    parsed.join(' ') === 'null null 1 2 true false "10.0.0.0/8" "loopback, 10.0.0.1"', parsed.join(' '));
  await check(t, 'Unset -> off', parseTrustProxy(undefined) === null);

  async function failedLogins(trustProxy) {
    const { base } = await startTestApp(t, { trustProxy });
    const first = await raw(base, '/admin/login');
    const token = tokenOf(first.body);
    const out = [];
    const orig = console.error;
    console.error = () => {}; // express-rate-limit warns once about X-Forwarded-For without trust proxy
    try {
      for (let i = 0; i < 6; i++) {
        const r = await raw(base, '/admin/login', { method: 'POST', headers: { cookie: first.cookie, 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': `203.0.113.${i + 1}` },
          body: new URLSearchParams({ _csrf: token, email: ADMIN.email, password: `wrong-${i}` }).toString() });
        out.push(r.status);
      }
    } finally {
      console.error = orig;
    }
    return out.join(',');
  }
  const off = await failedLogins(null);
  await check(t, 'Default (no proxy): 6 failed logins with 6 different X-Forwarded-For -> the 6th is 429', off === '401,401,401,401,401,429', off);
  const on = await failedLogins(1);
  await check(t, 'TRUST_PROXY=1: the forwarded address counts (6 different -> no 429; the setting really applies)', on === '401,401,401,401,401,401', on);
});

test('Registration error summary: fieldset targets can take focus (Codex)', async (t) => {
  const { base } = await startTestApp(t);
  const html = (await client(base).req('/registreerimine/')).body;
  for (const id of ['r-kogemus', 'a-summa', 'a-sagedus']) {
    await check(t, `fieldset #${id} has tabindex="-1"`, new RegExp(`<fieldset class="form-field" id="${id}" tabindex="-1"`).test(html));
  }
});
