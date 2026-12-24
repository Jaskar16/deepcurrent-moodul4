// The seed pictures step (scripts/assets.js): copies from the module 2 folder, and accepts pictures that are already in place.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { check, tempDir, removeDir } from './helpers.js';
import { copySeedImages } from '../scripts/assets.js';

test('Seed pictures: copied, already in place, or missing', async (t) => {
  const dir = tempDir();
  t.after(() => removeDir(dir));
  const [src, target] = ['src', 'target'].map((d) => path.join(dir, d));
  fs.mkdirSync(src);
  for (const w of [800, 1600]) fs.writeFileSync(path.join(src, `a-${w}.webp`), 'new');
  let r = copySeedImages(['a'], { src, target });
  await check(t, 'With the module 2 folder: 2 copied, none missing', r.copied === 2 && r.present === 0 && r.missing.length === 0, JSON.stringify(r));
  // The hand-in zip of module 4 has the pictures in public/images/expeditions/ and no module 2 next to it.
  r = copySeedImages(['a', 'b'], { src: path.join(dir, 'no-such-folder'), target });
  await check(t, 'Without it: a is already in place, only b is missing', r.copied === 0 && r.present === 2 && r.missing.join() === 'b-800.webp,b-1600.webp', JSON.stringify(r));
  await check(t, 'The pictures in place are untouched', fs.readFileSync(path.join(target, 'a-800.webp'), 'utf8') === 'new');
});

test('Docker start: copies only the seed pictures, so a missing module 3 build is not reported as missing pictures', async (t) => {
  const script = fs.readFileSync(new URL('../scripts/docker-start.sh', import.meta.url), 'utf8');
  const lines = script.split('\n').filter((l) => l.startsWith('node scripts/assets.js'));
  await check(t, 'One assets line, with --no-site', lines.length === 1 && lines[0].startsWith('node scripts/assets.js --no-site ||'), lines.join('|'));
});
