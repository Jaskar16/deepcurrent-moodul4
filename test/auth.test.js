// Admin login, logout, CSRF, guard and rate limit. Each test() starts its own app + DB.
import { test } from 'node:test';
import bcrypt from 'bcryptjs';
import { ADMIN, startTestApp, client, tokenOf, check, login } from './helpers.js';
import { seedAdmin } from '../scripts/seed.js';

test('anonymous visitor: guard, CSRF token, cookie flags, POST without a valid token', async (t) => {
  const { base } = await startTestApp(t);
  const c = client(base);

  let r = await c.req('/admin');
  await check(t, 'GET /admin without session redirects to login', r.status === 303 && r.location === '/admin/login', `${r.status} -> ${r.location}`);

  r = await c.req('/admin/login');
  const token = tokenOf(r.body);
  await check(t, 'Login page has a CSRF token', Boolean(token), `token length ${token?.length ?? 0}`);
  const cookieLine = r.setCookie.find((s) => s.startsWith('dc.sid=')) ?? '';
  await check(t, 'Session cookie is HttpOnly and SameSite=Lax', /HttpOnly/i.test(cookieLine) && /SameSite=Lax/i.test(cookieLine), cookieLine.replace(/=[^;]+;/, '=<id>;'));

  r = await c.req('/admin/login', { method: 'POST', form: { ...ADMIN } });
  await check(t, 'POST login without CSRF token -> 403', r.status === 403, `${r.status}`);
  r = await c.req('/admin/login', { method: 'POST', form: { _csrf: 'forged', ...ADMIN } });
  await check(t, 'POST login with a wrong CSRF token -> 403', r.status === 403, `${r.status}`);
});

test('invalid fields and a wrong password do not log in', async (t) => {
  const { base } = await startTestApp(t);
  const c = client(base);
  let r = await c.req('/admin/login');
  const token = tokenOf(r.body);

  r = await c.req('/admin/login', { method: 'POST', form: { _csrf: token, email: 'not-an-email', password: '' } });
  await check(t, 'POST login with invalid fields -> 422 + messages', r.status === 422 && r.body.includes('Kontrolli e-posti aadressi') && r.body.includes('Kirjuta parool.'), `${r.status}`);
  r = await c.req('/admin/login', { method: 'POST', form: { _csrf: token, email: ADMIN.email, password: 'wrong-password' } });
  await check(t, 'POST login with wrong password -> 401, not logged in', r.status === 401 && r.body.includes('Vale e-post või parool.'), `${r.status}`);
  r = await c.req('/admin');
  await check(t, '...and /admin still redirects to login', r.status === 303, `${r.status} -> ${r.location}`);
});

test('right password logs in with a new session id; logout needs the token', async (t) => {
  const { base } = await startTestApp(t);
  const c = client(base);
  let r = await c.req('/admin/login');
  const loginToken = tokenOf(r.body);
  const cookieBefore = c.cookie;

  r = await c.req('/admin/login', { method: 'POST', form: { _csrf: loginToken, ...ADMIN } });
  await check(t, 'POST login with right password -> 303 to /admin', r.status === 303 && r.location === '/admin', `${r.status} -> ${r.location}`);
  await check(t, 'Session id changes on login', c.cookie !== cookieBefore, c.cookie !== cookieBefore ? 'new id' : 'same id');

  r = await c.req('/admin');
  const rows = (r.body.match(/<th scope="row">/g) ?? []).length;
  await check(t, '/admin lists 6 expeditions after login', r.status === 200 && rows === 6, `${r.status}, ${rows} rows`);
  const adminToken = tokenOf(r.body);

  r = await c.req('/admin/logout', { method: 'POST', form: { _csrf: loginToken } });
  await check(t, 'Pre-login CSRF token no longer works after login -> 403', r.status === 403, `${r.status}`);
  r = await c.req('/admin/logout', { method: 'POST', form: {} });
  await check(t, 'POST logout without CSRF token -> 403', r.status === 403, `${r.status}`);
  r = await c.req('/admin/logout', { method: 'POST', form: { _csrf: adminToken } });
  await check(t, 'POST logout with token -> 303 to login', r.status === 303 && r.location === '/admin/login', `${r.status} -> ${r.location}`);
  r = await c.req('/admin');
  await check(t, 'After logout /admin redirects to login', r.status === 303 && r.location === '/admin/login', `${r.status} -> ${r.location}`);
});

test('rate limit: 5 failed logins, then 429 even for the right password', async (t) => {
  const { base } = await startTestApp(t);
  const c = client(base);
  let r = await c.req('/admin/login');
  const token = tokenOf(r.body);
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    r = await c.req('/admin/login', { method: 'POST', form: { _csrf: token, email: ADMIN.email, password: `wrong-${i}` } });
    statuses.push(r.status);
  }
  await check(t, 'Failed logins 1-5 -> 401, 6th -> 429', statuses.join(',') === '401,401,401,401,401,429', statuses.join(','));
  r = await c.req('/admin/login', { method: 'POST', form: { _csrf: token, ...ADMIN } });
  await check(t, '...the right password is blocked too while limited -> 429', r.status === 429, `${r.status}`);
});

test('passwords are stored only as bcrypt hashes', async (t) => {
  const { db } = await startTestApp(t);
  const row = db.prepare('SELECT password_hash FROM admins WHERE email = ?').get(ADMIN.email);
  await check(t, 'Stored value is a bcrypt hash, not the password', /^\$2[aby]\$12\$/.test(row?.password_hash ?? '') && row.password_hash !== ADMIN.password, `${row?.password_hash?.slice(0, 7)}...`);
  await check(t, '...and it matches the password', bcrypt.compareSync(ADMIN.password, row?.password_hash ?? ''), 'bcrypt.compare');
});

test('SQL parameters: input with quotes and SQL text is treated as data', async (t) => {
  const { db, base } = await startTestApp(t);
  const quoted = { email: "o'brien@example.com", password: 'quote-test-password-1' };
  seedAdmin(db, quoted.email, quoted.password);
  const c = client(base);
  let r = await c.req('/admin/login');
  r = await c.req('/admin/login', { method: 'POST', form: { _csrf: tokenOf(r.body), ...quoted } });
  await check(t, "Admin e-mail with an apostrophe logs in (no SQL error)", r.status === 303 && r.location === '/admin', `${r.status}`);

  const c2 = client(base);
  r = await c2.req('/admin/login');
  r = await c2.req('/admin/login', { method: 'POST', form: { _csrf: tokenOf(r.body), email: "x'or'1'='1@example.com", password: 'anything-1' } });
  const after = await c2.req('/admin');
  await check(t, 'Injection-shaped e-mail is refused (401/422) and does not log in', [401, 422].includes(r.status) && after.status === 303, `${r.status}, then /admin ${after.status}`);
  await check(t, '...tables still intact', db.prepare('SELECT COUNT(*) AS n FROM expeditions').get().n === 6, 'expeditions = 6');
});

test('health check answers without a session', async (t) => {
  const { base } = await startTestApp(t);
  const r = await client(base).req('/healthz');
  await check(t, 'GET /healthz -> 200 {"ok":true}, no cookie', r.status === 200 && r.body === '{"ok":true}' && r.setCookie.length === 0, `${r.status} ${r.body}`);
});
