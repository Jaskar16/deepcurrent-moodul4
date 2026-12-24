// Admin create / edit / delete of expeditions. Each test() starts its own app + DB.
import { test } from 'node:test';
import { startTestApp, client, tokenOf, check, login } from './helpers.js';

const VALID = {
  name: 'Öine süvamere šõu Žürii',
  category: 'Süvikud',
  short_description: 'Kümme päeva süviku kohal, et näha öist elu kahe kilomeetri sügavusel.',
  description:
    'Testekspeditsioon smoke-kontrolli jaoks. Kirjeldus peab olema vähemalt viiskümmend märki pikk, et läbida kontroll.',
  location: 'Testi süvik',
  region: 'Vaikne ookean',
  coordinates: '',
  depth_m: '4850',
  duration_days: '10',
  price_eur: '4900',
  start_date: '2027-10-01',
  end_date: '2027-10-10',
  seats_total: '10',
  seats_free: '4',
  difficulty: 'Keskmine',
  published: 'on',
};
const SLUG = 'oine-suvamere-sou-zurii';

async function setup(t) {
  const app = await startTestApp(t);
  const c = client(app.base);
  await login(c);
  const r = await c.req('/admin/expeditions/new');
  const token = tokenOf(r.body);
  const count = () => app.db.prepare('SELECT COUNT(*) AS n FROM expeditions').get().n;
  const bySlug = (slug) => app.db.prepare('SELECT * FROM expeditions WHERE slug = ?').get(slug);
  const byId = (id) => app.db.prepare('SELECT * FROM expeditions WHERE id = ?').get(id);
  return { ...app, c, r, token, count, bySlug, byId };
}

// Creates the test expedition through the form and returns its row (or undefined).
async function createOne({ c, token, bySlug }) {
  await c.req('/admin/expeditions', { method: 'POST', form: { ...VALID, _csrf: token } });
  return bySlug(SLUG);
}

test('create: valid form, stored types, unique slug', async (t) => {
  const s = await setup(t);
  await check(t, 'GET new form has a CSRF token', s.r.status === 200 && Boolean(s.token), `${s.r.status}`);

  const before = s.count();
  let r = await s.c.req('/admin/expeditions', { method: 'POST', form: { ...VALID, _csrf: s.token } });
  const created = s.bySlug(SLUG);
  await check(t, 'Create valid -> 303 + row exists with a transliterated slug', r.status === 303 && s.count() === before + 1 && Boolean(created),
    `${r.status} -> ${r.location}, rows ${before}->${s.count()}, slug ${created?.slug}`);
  await check(t, '...stored as numbers, checkbox on/off as 1/0', created?.depth_m === 4850 && created?.price_eur === 4900 && created?.published === 1 && created?.featured === 0,
    `depth ${created?.depth_m}, price ${created?.price_eur}, published ${created?.published}, featured ${created?.featured}`);

  r = await s.c.req('/admin/expeditions', { method: 'POST', form: { ...VALID, _csrf: s.token } });
  await check(t, 'Same name again gets a unique slug (-2)', r.status === 303 && Boolean(s.bySlug(`${SLUG}-2`)), `${r.status}`);
});

test('create: invalid form and missing CSRF token add nothing', async (t) => {
  const s = await setup(t);
  const n = s.count();
  let r = await s.c.req('/admin/expeditions', {
    method: 'POST',
    form: { ...VALID, _csrf: s.token, name: 'X', category: '', depth_m: '-5', end_date: '2027-09-01', seats_free: '99' },
  });
  await check(t, 'Create invalid -> 422 + no new row', r.status === 422 && s.count() === n, `${r.status}, rows ${n}->${s.count()}`);
  await check(t, '...Estonian messages next to the fields',
    r.body.includes('Nimi peab olema vähemalt 3 märki pikk.') && r.body.includes('Sügavus peab olema täisarv.') &&
    r.body.includes('Lõppkuupäev ei saa olla enne alguskuupäeva.') && r.body.includes('Vabu kohti ei saa olla rohkem kui kohti kokku.') &&
    r.body.includes('Vali kategooria.') && r.body.includes('id="f-name-error"'),
    'field messages and the cross-field ones (dates, seats) in the same round');
  await check(t, '...typed values are kept', r.body.includes('value="X"') && r.body.includes('value="-5"') && r.body.includes('Kümme päeva süviku kohal'), 'name, depth, short description');

  r = await s.c.req('/admin/expeditions', { method: 'POST', form: { ...VALID } });
  await check(t, 'Create without CSRF token -> 403 + no new row', r.status === 403 && s.count() === n, `${r.status}`);
});

test('edit: valid, invalid and without CSRF token', async (t) => {
  const s = await setup(t);
  const created = await createOne(s);
  const id = created?.id;
  let r = await s.c.req(`/admin/expeditions/${id}/edit`);
  await check(t, 'GET edit form shows the stored values', r.status === 200 && r.body.includes('value="4850"'), `${r.status}`);
  const token = tokenOf(r.body);

  r = await s.c.req(`/admin/expeditions/${id}`, { method: 'POST', form: { ...VALID, _csrf: token, name: 'Muudetud nimi', price_eur: '5200', published: '' } });
  let row = s.byId(id);
  await check(t, 'Edit valid -> 303 + row updated, slug unchanged', r.status === 303 && row?.name === 'Muudetud nimi' && row?.price_eur === 5200 && row?.published === 0 && row?.slug === SLUG,
    `${r.status}, name "${row?.name}", price ${row?.price_eur}, published ${row?.published}, slug ${row?.slug}`);
  r = await s.c.req(`/admin/expeditions/${id}`, { method: 'POST', form: { ...VALID, _csrf: token, price_eur: 'abc' } });
  row = s.byId(id);
  await check(t, 'Edit invalid -> 422 + row unchanged', r.status === 422 && row?.price_eur === 5200 && r.body.includes('Hind peab olema täisarv.'), `${r.status}, price ${row?.price_eur}`);
  r = await s.c.req(`/admin/expeditions/${id}`, { method: 'POST', form: { ...VALID, price_eur: '1' } });
  row = s.byId(id);
  await check(t, 'Edit without CSRF token -> 403 + row unchanged', r.status === 403 && row?.price_eur === 5200, `${r.status}`);
});

test('delete: confirm page, CSRF, delete', async (t) => {
  const s = await setup(t);
  const id = (await createOne(s))?.id;
  const n = s.count();
  let r = await s.c.req(`/admin/expeditions/${id}/delete`);
  await check(t, 'GET delete shows a confirm page and deletes nothing', r.status === 200 && r.body.includes('Jah, kustuta') && s.count() === n, `${r.status}`);
  r = await s.c.req(`/admin/expeditions/${id}/delete`, { method: 'POST', form: {} });
  await check(t, 'Delete without CSRF token -> 403 + row kept', r.status === 403 && s.count() === n, `${r.status}`);
  r = await s.c.req(`/admin/expeditions/${id}/delete`, { method: 'POST', form: { _csrf: s.token } });
  await check(t, 'Delete -> 303 + row gone', r.status === 303 && s.count() === n - 1 && !s.byId(id), `${r.status}, rows ${n}->${s.count()}`);
});

test('delete is blocked while registrations exist; unknown id is 404', async (t) => {
  const s = await setup(t);
  // registrations.expedition_id is ON DELETE RESTRICT.
  const seeded = s.bySlug('mustad-suitsetajad');
  s.db.prepare(`INSERT INTO registrations (expedition_id, participants, name, email, experience, adult, consent)
                VALUES (?, 1, 'Test', 'test@example.com', 'algaja', 1, 1)`).run(seeded.id);
  let r = await s.c.req(`/admin/expeditions/${seeded.id}/delete`, { method: 'POST', form: { _csrf: s.token } });
  await check(t, 'Delete with a registration -> 409 + clear message, row kept', r.status === 409 && r.body.includes('ei saa kustutada') && Boolean(s.bySlug('mustad-suitsetajad')), `${r.status}`);
  r = await s.c.req('/admin/expeditions/99999/edit');
  await check(t, 'Unknown id -> 404', r.status === 404, `${r.status}`);
});

test('SQL parameters: a name with quotes and SQL text is stored verbatim', async (t) => {
  const s = await setup(t);
  const name = "Robert'); DROP TABLE expeditions;-- \"süvik\"";
  const r = await s.c.req('/admin/expeditions', { method: 'POST', form: { ...VALID, _csrf: s.token, name } });
  const row = s.db.prepare('SELECT name FROM expeditions WHERE name = ?').get(name);
  await check(t, 'Create with SQL text in the name -> 303 + stored as typed, table intact', r.status === 303 && row?.name === name && s.count() === 7, `${r.status}, rows ${s.count()}`);
});

// Codex review M4 (high): an edit page opened before a booking used to put the booked seat back on save.
// The form now carries the free seats it was opened with; a save after a booking is refused (409).
test('edit: a stale form can not undo a booking (409, nothing saved); a fresh form saves', async (t) => {
  const s = await setup(t);
  const slug = 'kermadeci-suvik';
  const exp = s.bySlug(slug);
  let r = await s.c.req(`/admin/expeditions/${exp.id}/edit`);
  const token = tokenOf(r.body);
  const loaded = r.body.match(/name="seats_free_loaded" value="(\d+)"/)?.[1];
  await check(t, 'Edit form carries the hidden seats_free_loaded = DB value', loaded === String(exp.seats_free) && exp.seats_free === 3, `${loaded} vs ${exp.seats_free}`);
  // Everything the form would send back, as the admin saw it (only the price is changed by hand).
  const form = { _csrf: token, seats_free_loaded: loaded };
  for (const k of ['name', 'category', 'short_description', 'description', 'location', 'region', 'coordinates', 'depth_m',
    'duration_days', 'price_eur', 'start_date', 'end_date', 'seats_total', 'seats_free', 'difficulty']) form[k] = exp[k] == null ? '' : String(exp[k]);
  for (const k of ['featured', 'popular', 'published']) if (exp[k]) form[k] = 'on';
  form.price_eur = String(exp.price_eur + 100);

  // A visitor books 2 seats while the edit page is open (real registration form).
  const v = client(s.base);
  r = await v.req('/registreerimine/');
  r = await v.req('/registreerimine/ekspeditsioon', { method: 'POST', form: {
    _csrf: tokenOf(r.body), ekspeditsioon: slug, osalejad: '2', nimi: 'Mari Maasikas', email: 'mari@example.com',
    telefon: '', kogemus: 'moningane', markus: '', vanus: 'jah', nousolek: 'jah' } });
  const afterBooking = s.byId(exp.id).seats_free;
  await check(t, 'Booking took 2 seats (3 -> 1)', r.status === 303 && afterBooking === 1, `${r.status}, ${afterBooking}`);

  r = await s.c.req(`/admin/expeditions/${exp.id}`, { method: 'POST', form });
  let row = s.byId(exp.id);
  await check(t, 'Saving the stale form -> 409 with the Estonian message', r.status === 409 &&
    r.body.includes('Muudatusi ei salvestatud, sest vabade kohtade arv muutus vahepeal. Kontrolli välja „Vabu kohti“ ja salvesta uuesti.'), `${r.status}`);
  await check(t, 'Nothing saved: seats stay 1, price unchanged', row.seats_free === 1 && row.price_eur === exp.price_eur, `seats ${row.seats_free}, price ${row.price_eur}`);
  await check(t, 'The 409 form shows the current free seats and carries them as the new loaded value',
    /name="seats_free_loaded" value="1"/.test(r.body) && /name="seats_free"[^>]*value="1"/.test(r.body), r.body.match(/name="seats_free[^>]*>/g)?.join(' '));

  // A fresh form (opened after the booking) saves normally.
  r = await s.c.req(`/admin/expeditions/${exp.id}/edit`);
  const fresh = r.body.match(/name="seats_free_loaded" value="(\d+)"/)?.[1];
  r = await s.c.req(`/admin/expeditions/${exp.id}`, { method: 'POST', form: { ...form, _csrf: tokenOf(r.body), seats_free_loaded: fresh, seats_free: '1' } });
  row = s.byId(exp.id);
  await check(t, 'Fresh form -> 303, price saved, seats 1', r.status === 303 && row.price_eur === exp.price_eur + 100 && row.seats_free === 1,
    `${r.status}, price ${row.price_eur}, seats ${row.seats_free}`);
  // Garbage in the hidden field never matches.
  r = await s.c.req(`/admin/expeditions/${exp.id}`, { method: 'POST', form: { ...form, _csrf: tokenOf((await s.c.req(`/admin/expeditions/${exp.id}/edit`)).body), seats_free_loaded: 'x', seats_free: '3' } });
  row = s.byId(exp.id);
  await check(t, 'A non-number seats_free_loaded -> 409, seats stay 1', r.status === 409 && row.seats_free === 1, `${r.status}, seats ${row.seats_free}`);
});
