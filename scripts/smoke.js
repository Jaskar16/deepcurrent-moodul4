// Smoke check for the admin security rules. Needs a migrated + seeded DB and .env.
// Starts the app on a random port, runs the checks, prints each result, exits 1 if any fails.
import { config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const db = openDb();
const app = createApp({ db, sessionSecret: config.sessionSecret() });
const server = app.listen(0);
await new Promise((r) => server.once('listening', r));
const base = `http://localhost:${server.address().port}`;

let cookie = '';
async function req(path, { method = 'GET', form } = {}) {
  const res = await fetch(base + path, {
    method,
    redirect: 'manual',
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const set = res.headers.getSetCookie();
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const body = await res.text();
  return { status: res.status, location: res.headers.get('location'), body, setCookie: set };
}
const tokenOf = (html) => html.match(/name="_csrf" value="([^"]+)"/)?.[1];

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
  if (!ok) failed++;
}

const email = config.adminEmail();
const password = config.adminPassword();

let r = await req('/admin');
check('GET /admin without session redirects to login', r.status === 303 && r.location === '/admin/login', `${r.status} -> ${r.location}`);

r = await req('/admin/login');
const loginToken = tokenOf(r.body);
check('Login page has a CSRF token', Boolean(loginToken), `token length ${loginToken?.length ?? 0}`);
const cookieLine = r.setCookie.find((c) => c.startsWith('dc.sid=')) ?? '';
check('Session cookie is HttpOnly and SameSite=Lax', /HttpOnly/i.test(cookieLine) && /SameSite=Lax/i.test(cookieLine), cookieLine.replace(/=[^;]+;/, '=<id>;'));

r = await req('/admin/login', { method: 'POST', form: { email, password } });
check('POST login without CSRF token -> 403', r.status === 403, `${r.status}`);

r = await req('/admin/login', { method: 'POST', form: { _csrf: 'forged', email, password } });
check('POST login with a wrong CSRF token -> 403', r.status === 403, `${r.status}`);

r = await req('/admin/login', { method: 'POST', form: { _csrf: loginToken, email: 'not-an-email', password: '' } });
check('POST login with invalid fields -> 422 + messages', r.status === 422 && r.body.includes('Kontrolli e-posti aadressi') && r.body.includes('Kirjuta parool.'), `${r.status}`);

r = await req('/admin/login', { method: 'POST', form: { _csrf: loginToken, email, password: 'wrong-password' } });
check('POST login with wrong password -> 401, not logged in', r.status === 401 && r.body.includes('Vale e-post või parool.'), `${r.status}`);
r = await req('/admin');
check('...and /admin still redirects to login', r.status === 303, `${r.status} -> ${r.location}`);

const cookieBefore = cookie;
r = await req('/admin/login', { method: 'POST', form: { _csrf: loginToken, email, password } });
check('POST login with right password -> 303 to /admin', r.status === 303 && r.location === '/admin', `${r.status} -> ${r.location}`);
check('Session id changes on login', cookie !== cookieBefore, cookie !== cookieBefore ? 'new id' : 'same id');

r = await req('/admin');
const rows = (r.body.match(/<th scope="row">/g) ?? []).length;
check('/admin lists 6 expeditions after login', r.status === 200 && rows === 6, `${r.status}, ${rows} rows`);
const adminToken = tokenOf(r.body);

r = await req('/admin/logout', { method: 'POST', form: { _csrf: loginToken } });
check('Pre-login CSRF token no longer works after login -> 403', r.status === 403, `${r.status}`);

r = await req('/admin/logout', { method: 'POST', form: {} });
check('POST logout without CSRF token -> 403', r.status === 403, `${r.status}`);

r = await req('/admin/logout', { method: 'POST', form: { _csrf: adminToken } });
check('POST logout with token -> 303 to login', r.status === 303 && r.location === '/admin/login', `${r.status} -> ${r.location}`);
r = await req('/admin');
check('After logout /admin redirects to login', r.status === 303 && r.location === '/admin/login', `${r.status} -> ${r.location}`);

// Rate limit: 5 failed logins per IP per 15 min. Two failed attempts already happened above
// (the 422 and the 401), so attempts 3, 4, 5 must get 401 and attempt 6 must get 429.
r = await req('/admin/login');
const t2 = tokenOf(r.body);
const statuses = [];
for (let i = 0; i < 4; i++) {
  r = await req('/admin/login', { method: 'POST', form: { _csrf: t2, email, password: `wrong-${i}` } });
  statuses.push(r.status);
}
check('Failed logins 3-5 -> 401, 6th -> 429', statuses.join(',') === '401,401,401,429', statuses.join(','));
r = await req('/admin/login', { method: 'POST', form: { _csrf: t2, email, password } });
check('...the right password is blocked too while limited -> 429', r.status === 429, `${r.status}`);

server.close();
db.close();
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
