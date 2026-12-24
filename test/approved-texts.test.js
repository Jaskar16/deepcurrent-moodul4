// Migration 012: a database seeded with the old wording gets the approved texts. In a description the admin edited only
// the old phrase changes; coordinates and alt texts the admin changed stay.
import { test } from 'node:test';
import fs from 'node:fs';
import { startTestApp, check } from './helpers.js';
import { migrate } from '../scripts/migrate.js';

const seed = JSON.parse(fs.readFileSync(new URL('../seed/expeditions.json', import.meta.url), 'utf8'));
const alts = JSON.parse(fs.readFileSync(new URL('../seed/image-alts.json', import.meta.url), 'utf8'));
const seeded = (slug) => seed.find((e) => e.slug === slug);

// The database as it was before: old texts, migration 012 not run yet.
function makeOld(db) {
  db.exec(`
    UPDATE expeditions SET description = replace(description, 'pikim ja kõige nõudlikum', 'pikim ja nõudlikum') WHERE slug = 'kermadeci-suvik';
    UPDATE expeditions SET description = replace(description, 'jääalust elu', 'jää alust elu') WHERE slug = 'frami-vain';
    UPDATE expeditions SET coordinates = '48°50′ N, 16°30′ W' WHERE slug = 'porcupine-suvatasandik';
    UPDATE expedition_images SET alt = 'Põhjakaamera raam laugel pehmel põhjal, ümberringi meripurgid ja langev merelumi.' WHERE file = '11-exp-abyss';
    UPDATE expedition_images SET alt = 'Allveerobot valgustab veealuse mäe järsul nõlval kasvavaid korallaedu ja käsnu.' WHERE file = '10-exp-seamount';
    UPDATE expedition_images SET alt = 'Vaade merejää alt: allveerobot tõuseb kaabli otsas jääaugu poole, jää pragudest paistab sinakasrohelist valgust.' WHERE file = '04-exp-ice';
    DELETE FROM schema_migrations WHERE name = '012_approved_texts.sql';
  `);
}
const exp = (db, slug) => db.prepare('SELECT * FROM expeditions WHERE slug = ?').get(slug);

test('Migration 012: old seed texts become the approved ones', async (t) => {
  const { db } = await startTestApp(t);
  makeOld(db);
  await check(t, 'Set-up: the old texts are in', exp(db, 'porcupine-suvatasandik').coordinates.startsWith('48°50′') && exp(db, 'frami-vain').description !== seeded('frami-vain').kirjeldus);
  const ran = migrate(db);
  await check(t, 'Only 012 runs', ran.join() === '012_approved_texts.sql', ran.join());
  for (const slug of ['kermadeci-suvik', 'frami-vain']) await check(t, `${slug}: description = seed`, exp(db, slug).description === seeded(slug).kirjeldus);
  await check(t, 'Porcupine: coordinates = seed (49°00′ N)', exp(db, 'porcupine-suvatasandik').coordinates === seeded('porcupine-suvatasandik').koordinaadid && seeded('porcupine-suvatasandik').koordinaadid.startsWith('49°00′ N'));
  const images = db.prepare("SELECT file, alt FROM expedition_images WHERE source = 'seed'").all();
  await check(t, 'Every seed picture has its seed alt text', images.length > 0 && images.every((i) => i.alt === alts[i.file]), images.filter((i) => i.alt !== alts[i.file]).map((i) => i.file).join());
});

test('Migration 012: seats and texts the admin changed stay', async (t) => {
  const { db } = await startTestApp(t);
  makeOld(db);
  db.exec(`UPDATE expeditions SET coordinates = '50°00′ N, 17°00′ W', seats_free = 1 WHERE slug = 'porcupine-suvatasandik';
    UPDATE expedition_images SET alt = 'Admini enda kirjeldus pildile.' WHERE file = '11-exp-abyss'`);
  db.prepare("UPDATE expeditions SET description = 'Admini algus. Jää all on jää alust elu. Admini lõpp.' WHERE slug = 'frami-vain'").run();
  migrate(db);
  const own012 = exp(db, 'frami-vain').description;
  await check(t, 'Edited description: only the old phrase is swapped', own012 === 'Admini algus. Jää all on jääalust elu. Admini lõpp.', own012);
  const p = exp(db, 'porcupine-suvatasandik');
  await check(t, 'Coordinates and free seats unchanged', p.coordinates === '50°00′ N, 17°00′ W' && p.seats_free === 1, `${p.coordinates} ${p.seats_free}`);
  const own = db.prepare("SELECT DISTINCT alt FROM expedition_images WHERE file = '11-exp-abyss'").all();
  await check(t, 'Own alt text unchanged', own.length === 1 && own[0].alt === 'Admini enda kirjeldus pildile.');
});
