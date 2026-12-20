// Smoke checks for admin create / edit / delete of expeditions. Uses a throwaway DB.
import { startTestApp, client, tokenOf, check, finish, login } from './lib/harness.js';

const { db, base, stop } = await startTestApp();
const c = client(base);
const count = () => db.prepare('SELECT COUNT(*) AS n FROM expeditions').get().n;
const bySlug = (slug) => db.prepare('SELECT * FROM expeditions WHERE slug = ?').get(slug);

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

let token = await login(c);
let r = await c.req('/admin/expeditions/new');
check('GET new form has a CSRF token', r.status === 200 && Boolean(tokenOf(r.body)), `${r.status}`);
token = tokenOf(r.body);

const before = count();
r = await c.req('/admin/expeditions', { method: 'POST', form: { ...VALID, _csrf: token } });
const created = bySlug('oine-suvamere-sou-zurii');
check('Create valid -> 303 + row exists with a transliterated slug', r.status === 303 && count() === before + 1 && Boolean(created),
  `${r.status} -> ${r.location}, rows ${before}->${count()}, slug ${created?.slug}`);
check('...stored as numbers, checkbox on/off as 1/0', created?.depth_m === 4850 && created?.price_eur === 4900 && created?.published === 1 && created?.featured === 0,
  `depth ${created?.depth_m}, price ${created?.price_eur}, published ${created?.published}, featured ${created?.featured}`);

r = await c.req('/admin/expeditions', { method: 'POST', form: { ...VALID, _csrf: token } });
check('Same name again gets a unique slug (-2)', r.status === 303 && Boolean(bySlug('oine-suvamere-sou-zurii-2')), `${r.status}`);

const n = count();
r = await c.req('/admin/expeditions', {
  method: 'POST',
  form: { ...VALID, _csrf: token, name: 'X', category: '', depth_m: '-5', end_date: '2027-09-01', seats_free: '99' },
});
check('Create invalid -> 422 + no new row', r.status === 422 && count() === n, `${r.status}, rows ${n}->${count()}`);
check('...Estonian messages next to the fields',
  r.body.includes('Nimi peab olema vähemalt 3 tähemärki.') && r.body.includes('Sügavus peab olema täisarv.') &&
  r.body.includes('Lõppkuupäev ei saa olla enne alguskuupäeva.') && r.body.includes('Vabu kohti ei saa olla rohkem kui kohti kokku.') &&
  r.body.includes('Vali kategooria.') && r.body.includes('id="f-name-error"'),
  'field messages and the cross-field ones (dates, seats) in the same round');
check('...typed values are kept', r.body.includes('value="X"') && r.body.includes('value="-5"') && r.body.includes('Kümme päeva süviku kohal'), 'name, depth, short description');

r = await c.req('/admin/expeditions', { method: 'POST', form: { ...VALID } });
check('Create without CSRF token -> 403 + no new row', r.status === 403 && count() === n, `${r.status}`);

const id = created.id;
r = await c.req(`/admin/expeditions/${id}/edit`);
check('GET edit form shows the stored values', r.status === 200 && r.body.includes('value="4850"'), `${r.status}`);
token = tokenOf(r.body);
r = await c.req(`/admin/expeditions/${id}`, { method: 'POST', form: { ...VALID, _csrf: token, name: 'Muudetud nimi', price_eur: '5200', published: '' } });
let row = db.prepare('SELECT * FROM expeditions WHERE id = ?').get(id);
check('Edit valid -> 303 + row updated, slug unchanged', r.status === 303 && row.name === 'Muudetud nimi' && row.price_eur === 5200 && row.published === 0 && row.slug === 'oine-suvamere-sou-zurii',
  `${r.status}, name "${row.name}", price ${row.price_eur}, published ${row.published}, slug ${row.slug}`);
r = await c.req(`/admin/expeditions/${id}`, { method: 'POST', form: { ...VALID, _csrf: token, price_eur: 'abc' } });
row = db.prepare('SELECT * FROM expeditions WHERE id = ?').get(id);
check('Edit invalid -> 422 + row unchanged', r.status === 422 && row.price_eur === 5200 && r.body.includes('Hind peab olema täisarv.'), `${r.status}, price ${row.price_eur}`);
r = await c.req(`/admin/expeditions/${id}`, { method: 'POST', form: { ...VALID, price_eur: '1' } });
row = db.prepare('SELECT * FROM expeditions WHERE id = ?').get(id);
check('Edit without CSRF token -> 403 + row unchanged', r.status === 403 && row.price_eur === 5200, `${r.status}`);

r = await c.req(`/admin/expeditions/${id}/delete`);
check('GET delete shows a confirm page and deletes nothing', r.status === 200 && r.body.includes('Jah, kustuta') && count() === n, `${r.status}`);
r = await c.req(`/admin/expeditions/${id}/delete`, { method: 'POST', form: {} });
check('Delete without CSRF token -> 403 + row kept', r.status === 403 && count() === n, `${r.status}`);
r = await c.req(`/admin/expeditions/${id}/delete`, { method: 'POST', form: { _csrf: token } });
check('Delete -> 303 + row gone', r.status === 303 && count() === n - 1 && !db.prepare('SELECT 1 FROM expeditions WHERE id = ?').get(id), `${r.status}, rows ${n}->${count()}`);

// An expedition with a registration can't be deleted (registrations.expedition_id is ON DELETE RESTRICT).
const seeded = bySlug('mustad-suitsetajad');
db.prepare(`INSERT INTO registrations (expedition_id, participants, name, email, experience, adult, consent)
            VALUES (?, 1, 'Test', 'test@example.com', 'algaja', 1, 1)`).run(seeded.id);
r = await c.req(`/admin/expeditions/${seeded.id}/delete`, { method: 'POST', form: { _csrf: token } });
check('Delete with a registration -> 409 + clear message, row kept', r.status === 409 && r.body.includes('ei saa kustutada') && Boolean(bySlug('mustad-suitsetajad')), `${r.status}`);

r = await c.req('/admin/expeditions/99999/edit');
check('Unknown id -> 404', r.status === 404, `${r.status}`);

stop();
finish();
