// Copies the optimised Module 2 WebPs (800 + 1600 px) that the seed data uses into
// public/images/expeditions/. Source folder: ../moodul2/optimized, or ASSETS_SRC in .env.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../src/config.js';

export const SEED_WIDTHS = [800, 1600];
export const SEED_DIR = path.join(ROOT, 'public/images/expeditions');

export function copySeedImages(stems) {
  const src = path.resolve(ROOT, process.env.ASSETS_SRC || '../moodul2/optimized');
  fs.mkdirSync(SEED_DIR, { recursive: true });
  const missing = [];
  let copied = 0;
  for (const stem of stems) {
    for (const w of SEED_WIDTHS) {
      const name = `${stem}-${w}.webp`;
      const from = path.join(src, name);
      if (!fs.existsSync(from)) {
        missing.push(name);
        continue;
      }
      fs.copyFileSync(from, path.join(SEED_DIR, name));
      copied++;
    }
  }
  return { src, copied, missing };
}

export function seedStems() {
  const expeditions = JSON.parse(fs.readFileSync(path.join(ROOT, 'seed/expeditions.json'), 'utf8'));
  return [...new Set(expeditions.flatMap((e) => e.pildid))];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { src, copied, missing } = copySeedImages(seedStems());
  console.log(`Copied ${copied} WebP files from ${src} to public/images/expeditions/.`);
  if (missing.length) {
    console.warn(`Missing (${missing.length}): ${missing.join(', ')}`);
    process.exitCode = 1;
  }
}
