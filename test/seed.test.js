// npm run seed: a normal run only adds what is missing; --reset puts the seed expeditions back to the seed values.
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { openDb } from '../src/db.js';
import { check, tempDir, removeDir, ADMIN } from './helpers.js';
import { migrate } from '../scripts/migrate.js';
import { seedExpeditions, seedAdmin } from '../scripts/seed.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEED = JSON.parse(fs.readFileSync(path.join(ROOT, 'seed/expeditions.json'), 'utf8'));

// A migrated and seeded database in a temp folder.
function seededDb(t) {
  const dir = tempDir();
  const db = openDb(path.join(dir, 'seed.db'));
  t.after(() => { db.close(); removeDir(dir); });
  migrate(db);
  seedExpeditions(db);
  seedAdmin(db, ADMIN.email, ADMIN.password);
  return { db, dir };
}

// Every row of every table, SQLite's own counters too: { table: ["row as JSON", ...] }.
function everything(db) {
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
  return Object.fromEntries(names.map((n) => [n, db.prepare('SELECT * FROM "' + n + '" ORDER BY rowid').all().map((r) => JSON.stringify(r))]));
}
const changedTables = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((n) => JSON.stringify(a[n]) !== JSON.stringify(b[n]));
const exp = (db, slug) => db.prepare('SELECT * FROM expeditions WHERE slug = ?').get(slug);

// What an admin and two visitors leave behind: edited texts and price, booked seats, changed pictures, an own expedition.
function use(db) {
  const kermadec = exp(db, 'kermadeci-suvik').id;
  const frami = exp(db, 'frami-vain').id;
  db.exec(`
    UPDATE expeditions SET name = 'Uus nimi', description = 'Admini enda kirjeldus.', price_eur = 9999, seats_free = 1 WHERE slug = 'kermadeci-suvik';
    UPDATE expeditions SET published = 0 WHERE slug = 'great-meteor';
    INSERT INTO expeditions (name, slug, category, short_description, description, location, region, depth_m, duration_days, price_eur, start_date, end_date)
      VALUES ('Oma reis', 'oma-reis', 'Süvikud', 'Lühike.', 'Pikk.', 'Koht', 'Vaikne ookean', 1000, 5, 100, '2027-06-01', '2027-06-05');
  `);
  db.prepare("INSERT INTO registrations (expedition_id, participants, name, email, experience, adult, consent, total_eur) VALUES (?, 2, 'Mari', 'mari@example.com', 'algaja', 1, 1, 16800)").run(kermadec);
  db.prepare("DELETE FROM expedition_images WHERE expedition_id = ? AND sort = 0").run(frami);
  db.prepare("UPDATE expedition_images SET alt = 'Admini enda kirjeldus pildile.' WHERE expedition_id = ? AND sort = 1").run(frami);
  db.prepare("INSERT INTO expedition_images (expedition_id, file, alt, sort, source, widths) VALUES (?, 'oma-pilt', 'Üles laaditud pilt.', 9, 'upload', '800')").run(frami);
}

test('Seed again: a fresh database stays exactly the same', async (t) => {
  const { db } = seededDb(t);
  const before = everything(db);
  await check(t, 'Set-up: 6 expeditions, 18 images, 1 admin', before.expeditions.length === 6 && before.expedition_images.length === 18 && before.admins.length === 1);
  migrate(db);
  const added = seedExpeditions(db);
  seedAdmin(db, ADMIN.email, ADMIN.password);
  const changed = changedTables(before, everything(db));
  await check(t, 'No row of any table changed, nothing added', changed.length === 0 && added === 0, `changed: ${changed.join()}; added ${added}`);
});

test('Seed again: what the admin edited and visitors booked stays', async (t) => {
  const { db } = seededDb(t);
  use(db);
  const before = everything(db);
  migrate(db);
  seedExpeditions(db);
  seedAdmin(db, ADMIN.email, ADMIN.password);
  const changed = changedTables(before, everything(db));
  await check(t, 'No row of any table changed', changed.length === 0, `changed: ${changed.join()}`);
  const k = exp(db, 'kermadeci-suvik');
  await check(t, 'Kermadec: the free seat, name and price are the edited ones', k.seats_free === 1 && k.name === 'Uus nimi' && k.price_eur === 9999, `${k.seats_free} ${k.name} ${k.price_eur}`);
});

test('Seed again: only a missing expedition is added, with its pictures', async (t) => {
  const { db } = seededDb(t);
  use(db);
  const before = everything(db);
  db.prepare("DELETE FROM expeditions WHERE slug = 'porcupine-suvatasandik'").run();
  const added = seedExpeditions(db);
  const p = exp(db, 'porcupine-suvatasandik');
  const files = p ? db.prepare('SELECT file FROM expedition_images WHERE expedition_id = ? ORDER BY sort').all(p.id).map((r) => r.file) : [];
  const wanted = SEED.find((e) => e.slug === 'porcupine-suvatasandik');
  await check(t, 'Porcupine is back with the seed seats and pictures', p?.seats_free === wanted.kohti_vabu && files.join() === wanted.pildid.join(), files.join());
  const others = (all) => all.expeditions.filter((r) => !r.includes('"slug":"porcupine-suvatasandik"')).join('\n');
  await check(t, 'It is the only one added, the others are untouched', added === 1 && others(before) === others(everything(db)), `added ${added}`);
});

test('Seed with reset: the seed expeditions get their seed values back, the rest stays', async (t) => {
  const { db } = seededDb(t);
  use(db);
  const before = everything(db);
  const count = seedExpeditions(db, { reset: true });
  const seedOf = (slug) => SEED.find((e) => e.slug === slug);
  const wrong = SEED.filter((e) => { const r = exp(db, e.slug); return r.name !== e.nimi || r.description !== e.kirjeldus || r.price_eur !== e.hind_eur || r.seats_free !== e.kohti_vabu; });
  await check(t, 'Six reset: names, texts, prices and free seats as in the seed file', count === 6 && wrong.length === 0, wrong.map((e) => e.slug).join());
  const pics = db.prepare("SELECT file, source FROM expedition_images WHERE expedition_id = ? ORDER BY sort").all(exp(db, 'frami-vain').id);
  await check(t, 'Seed pictures are back, the uploaded one stays', pics.map((p) => p.file).join() === [...seedOf('frami-vain').pildid, 'oma-pilt'].join(), JSON.stringify(pics));
  const after = everything(db);
  await check(t, 'Registrations, the own expedition and the hidden state stay',
    after.registrations.join() === before.registrations.join() && after.registrations.length === 1 && exp(db, 'oma-reis')?.price_eur === 100 && exp(db, 'great-meteor').published === 0);
});

test('Admin password: a new one in .env is taken over, the same one writes nothing', async (t) => {
  const { db } = seededDb(t);
  const hash = () => db.prepare('SELECT password_hash AS h FROM admins WHERE email = ?').get(ADMIN.email).h;
  const first = hash();
  await check(t, 'Same password: same hash', seedAdmin(db, ADMIN.email, ADMIN.password) === false && hash() === first);
  await check(t, 'New password: saved', seedAdmin(db, ADMIN.email, 'another-password-2') === true && bcrypt.compareSync('another-password-2', hash()));
});

test('The seed command: only --reset resets', async (t) => {
  const { db, dir } = seededDb(t);
  // No picture folder: this run must not copy anything into the project.
  const env = { ...process.env, ENV_FILE: path.join(dir, 'none.env'), DB_FILE: path.join(dir, 'seed.db'), ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password, ASSETS_SRC: path.join(dir, 'no-pictures') };
  const seed = (...args) => execFileSync(process.execPath, ['scripts/seed.js', ...args], { cwd: ROOT, env, encoding: 'utf8', stdio: 'pipe' });
  const seats = () => exp(db, 'kermadeci-suvik').seats_free;
  db.prepare("UPDATE expeditions SET seats_free = 1 WHERE slug = 'kermadeci-suvik'").run();
  const normal = seed();
  await check(t, 'npm run seed: the booked seats stay booked, and it says so', seats() === 1 && normal.includes('Added 0 expeditions.'), `${seats()} seats; ${normal}`);
  const reset = seed('--reset');
  await check(t, 'npm run seed -- --reset: 3 free seats again, and it says so', seats() === 3 && reset.includes('Reset 6 expeditions'), `${seats()} seats; ${reset}`);
});
