// Loads the six expeditions from seed/expeditions.json and creates the first admin from .env.
// Safe to run twice: expeditions are matched by slug, the admin by e-mail.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { ROOT, config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { migrate } from './migrate.js';
import { copySeedImages, seedStems } from './assets.js';

const BCRYPT_ROUNDS = 12;

export function seedExpeditions(db) {
  const expeditions = JSON.parse(fs.readFileSync(path.join(ROOT, 'seed/expeditions.json'), 'utf8'));
  const alts = JSON.parse(fs.readFileSync(path.join(ROOT, 'seed/image-alts.json'), 'utf8'));

  const upsert = db.prepare(`
    INSERT INTO expeditions (
      name, slug, category, short_description, description, location, region, coordinates,
      depth_m, duration_days, price_eur, start_date, end_date, seats_total, seats_free,
      difficulty, featured, popular, published
    ) VALUES (
      @name, @slug, @category, @short_description, @description, @location, @region, @coordinates,
      @depth_m, @duration_days, @price_eur, @start_date, @end_date, @seats_total, @seats_free,
      @difficulty, @featured, @popular, 1
    )
    ON CONFLICT (slug) DO UPDATE SET
      name = excluded.name, category = excluded.category,
      short_description = excluded.short_description, description = excluded.description,
      location = excluded.location, region = excluded.region, coordinates = excluded.coordinates,
      depth_m = excluded.depth_m, duration_days = excluded.duration_days, price_eur = excluded.price_eur,
      start_date = excluded.start_date, end_date = excluded.end_date,
      seats_total = excluded.seats_total, seats_free = excluded.seats_free,
      difficulty = excluded.difficulty, featured = excluded.featured, popular = excluded.popular,
      updated_at = datetime('now')
  `);
  const findId = db.prepare('SELECT id FROM expeditions WHERE slug = ?');
  // Only seed images are replaced on a rerun; images the admin uploaded stay.
  const clearImages = db.prepare("DELETE FROM expedition_images WHERE expedition_id = ? AND source = 'seed'");
  const addImage = db.prepare(
    'INSERT INTO expedition_images (expedition_id, file, alt, sort) VALUES (?, ?, ?, ?)'
  );

  db.transaction(() => {
    for (const e of expeditions) {
      upsert.run({
        name: e.nimi,
        slug: e.slug,
        category: e.kategooria,
        short_description: e.luhikirjeldus,
        description: e.kirjeldus,
        location: e.asukoht,
        region: e.ookean,
        coordinates: e.koordinaadid,
        depth_m: e.sugavus_m,
        duration_days: e.kestus_paeva,
        price_eur: e.hind_eur,
        start_date: e.algus,
        end_date: e.lopp,
        seats_total: e.kohti_kokku,
        seats_free: e.kohti_vabu,
        difficulty: e.raskusaste,
        featured: e.featured ? 1 : 0,
        popular: e.popular ? 1 : 0,
      });
      const { id } = findId.get(e.slug);
      clearImages.run(id);
      e.pildid.forEach((file, i) => addImage.run(id, file, alts[file] ?? '', i));
    }
  })();
  return expeditions.length;
}

export function seedAdmin(db, email, password) {
  const hash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  db.prepare(
    `INSERT INTO admins (email, password_hash) VALUES (?, ?)
     ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash`
  ).run(email, hash);
}

// Runs only as `npm run seed`, so the smoke checks can import the functions above.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb();
  migrate(db);
  const count = seedExpeditions(db);
  seedAdmin(db, config.adminEmail(), config.adminPassword());
  const images = db.prepare('SELECT COUNT(*) AS n FROM expedition_images').get().n;
  console.log(`Seeded ${count} expeditions, ${images} images and admin ${config.adminEmail()}.`);
  const assets = copySeedImages(seedStems());
  console.log(`Copied ${assets.copied} seed WebP files from ${assets.src} to public/images/expeditions/.${assets.present ? ` Already there: ${assets.present}.` : ''}`);
  if (assets.missing.length) console.warn(`Missing image files (${assets.missing.length}): ${assets.missing.join(', ')}`);
  db.close();
}
