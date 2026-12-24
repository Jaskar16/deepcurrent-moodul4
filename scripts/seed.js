// Adds the expeditions of seed/expeditions.json that are missing and creates the admin from .env.
// Expeditions are matched by slug: one that is already there is left alone, with its pictures, whatever the admin
// or a booking changed. `npm run seed -- --reset` puts them back to the seed values instead, the free seats too.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { ROOT, config } from '../src/config.js';
import { openDb } from '../src/db.js';
import { migrate } from './migrate.js';
import { copySeedImages, seedStems } from './assets.js';

const BCRYPT_ROUNDS = 12;

// Returns how many expeditions it added (or reset).
export function seedExpeditions(db, { reset = false } = {}) {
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
  // Only seed images are replaced on a reset; images the admin uploaded stay.
  const clearImages = db.prepare("DELETE FROM expedition_images WHERE expedition_id = ? AND source = 'seed'");
  const addImage = db.prepare(
    'INSERT INTO expedition_images (expedition_id, file, alt, sort) VALUES (?, ?, ?, ?)'
  );

  let written = 0;
  db.transaction(() => {
    for (const e of expeditions) {
      if (!reset && findId.get(e.slug)) continue;
      written++;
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
  return written;
}

// The password in .env is the admin's password (the admin pages can't change it), so a new one there is taken over.
// Returns false when the admin already has it: nothing is written then.
export function seedAdmin(db, email, password) {
  const admin = db.prepare('SELECT password_hash FROM admins WHERE email = ?').get(email);
  if (admin && bcrypt.compareSync(password, admin.password_hash)) return false;
  const hash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  db.prepare(
    `INSERT INTO admins (email, password_hash) VALUES (?, ?)
     ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash`
  ).run(email, hash);
  return true;
}

// Runs only as `npm run seed`, so the smoke checks can import the functions above.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = openDb();
  migrate(db);
  const reset = process.argv.includes('--reset');
  const count = seedExpeditions(db, { reset });
  const adminSaved = seedAdmin(db, config.adminEmail(), config.adminPassword());
  console.log(reset ? `Reset ${count} expeditions to the seed values.` : `Added ${count} expeditions. Those already in the database were not changed.`);
  console.log(`Admin ${config.adminEmail()}: ${adminSaved ? 'saved with the password from .env' : 'no change'}.`);
  const assets = copySeedImages(seedStems());
  console.log(`Copied ${assets.copied} seed WebP files from ${assets.src} to public/images/expeditions/.${assets.present ? ` Already there: ${assets.present}.` : ''}`);
  if (assets.missing.length) console.warn(`Missing image files (${assets.missing.length}): ${assets.missing.join(', ')}`);
  db.close();
}
