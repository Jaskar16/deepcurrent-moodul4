// Admin lists of registrations and donations: login required, newest first, 20 per page, stored HTML escaped.
import { test } from 'node:test';
import { startTestApp, client, check, login } from './helpers.js';

const rowNames = (html) => [...html.matchAll(/<th scope="row">([^<]*)<\/th>/g)].map((m) => m[1]);

test('Admin: registrations list needs login, escapes content, newest first, 20 per page', async (t) => {
  const { base, db } = await startTestApp(t);
  let r = await client(base).req('/admin/registrations');
  await check(t, 'Without login -> 303 to /admin/login', r.status === 303 && r.location === '/admin/login', `${r.status} ${r.location}`);
  const exp = db.prepare("SELECT id FROM expeditions WHERE slug = 'great-meteor'").get().id;
  const insert = db.prepare(`INSERT INTO registrations (expedition_id, participants, name, email, experience, notes, adult, consent, total_eur, created_at)
    VALUES (?, 1, ?, ?, 'algaja', ?, 1, 1, 5800, datetime('2027-01-01', ? || ' minutes'))`);
  for (let i = 1; i <= 24; i++) insert.run(exp, `Osaleja ${i}`, `o${i}@example.com`, null, String(i));
  insert.run(exp, '<script>alert(1)</script>', 'x@example.com', '<img src=x onerror=alert(2)>', '25');
  const c = client(base);
  await login(c);
  r = await c.req('/admin/registrations');
  const names = rowNames(r.body);
  await check(t, 'Page 1: 20 rows, newest first (the stored script is first)', r.status === 200 && names.length === 20 &&
    names[0] === '&lt;script&gt;alert(1)&lt;/script&gt;' && names[1] === 'Osaleja 24' && names[19] === 'Osaleja 6', names.slice(0, 3).join());
  await check(t, 'Stored HTML is escaped (no live <script> or <img onerror>)', !r.body.includes('<script>alert(1)') && !r.body.includes('<img src=x') &&
    r.body.includes('&lt;img src&#x3D;x onerror&#x3D;alert(2)&gt;'));
  await check(t, 'Shows expedition name and the stored total', r.body.includes('Great Meteori veealune mägi') && r.body.includes('5\u00A0800\u00A0€'));
  await check(t, 'Page links: "Lehekülg 1 / 2", ?lk=2', r.body.includes('href="/admin/registrations?lk=2"') && r.body.includes('Lehekülg 1 / 2'));
  r = await c.req('/admin/registrations?lk=2');
  await check(t, 'Page 2: the 5 oldest', rowNames(r.body).join() === 'Osaleja 5,Osaleja 4,Osaleja 3,Osaleja 2,Osaleja 1', rowNames(r.body).join());
  r = await c.req('/admin/registrations?lk=abc');
  await check(t, '?lk=abc -> page 1', r.status === 200 && r.body.includes('Lehekülg 1 / 2'));
  r = await c.req('/admin');
  await check(t, 'Dashboard links to both lists', r.body.includes('href="/admin/registrations"') && r.body.includes('href="/admin/donations"'));
});

test('Admin: donations list needs login, escapes content, newest first, 20 per page', async (t) => {
  const { base, db } = await startTestApp(t);
  let r = await client(base).req('/admin/donations');
  await check(t, 'Without login -> 303 to /admin/login', r.status === 303 && r.location === '/admin/login', `${r.status} ${r.location}`);
  const insert = db.prepare(`INSERT INTO donations (amount_cents, frequency, name, email, message, consent, created_at)
    VALUES (?, ?, ?, ?, ?, 1, datetime('2027-01-01', ? || ' minutes'))`);
  for (let i = 1; i <= 24; i++) insert.run(500 + i, 'once', `Annetaja ${i}`, `a${i}@example.com`, null, String(i));
  insert.run(104050, 'monthly', '<script>alert(1)</script>', 'x@example.com', '<img src=x onerror=alert(2)>', '25');
  const c = client(base);
  await login(c);
  r = await c.req('/admin/donations');
  const amounts = rowNames(r.body);
  await check(t, 'Page 1: 20 rows, newest first: 1 040,50 € then 5,24 €', r.status === 200 && amounts.length === 20 &&
    amounts[0] === '1\u00A0040,50\u00A0€' && amounts[1] === '5,24\u00A0€', amounts.slice(0, 3).join());
  await check(t, 'Stored HTML is escaped', !r.body.includes('<script>alert(1)') && !r.body.includes('<img src=x') &&
    r.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;') && r.body.includes('&lt;img src&#x3D;x onerror&#x3D;alert(2)&gt;'));
  r = await c.req('/admin/donations?lk=2');
  await check(t, 'Page 2: 5 rows, oldest last (5,01 €)', rowNames(r.body).length === 5 && rowNames(r.body)[4] === '5,01\u00A0€', rowNames(r.body).join());
});
