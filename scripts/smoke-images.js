// Smoke checks for expedition image upload, alt text, reorder and remove. Uses a throwaway DB + uploads folder.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { startTestApp, client, tokenOf, check, finish, login } from './lib/harness.js';

const { db, base, dir, stop } = await startTestApp();
const c = client(base);
const uploadDir = path.join(dir, 'uploads', 'expeditions');
const exp = db.prepare("SELECT id FROM expeditions WHERE slug = 'mustad-suitsetajad'").get();
const imagesOf = (id = exp.id) =>
  db.prepare('SELECT * FROM expedition_images WHERE expedition_id = ? ORDER BY sort, id').all(id);
const filesOnDisk = () => (fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir).sort() : []);

const solid = (w, h, format) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 10, g: 90, b: 110 } } })[format]().toBuffer();
const bigJpeg = await solid(1800, 1200, 'jpeg');
const smallPng = await solid(600, 400, 'png');
const ALT = 'Testpilt: türkiissinine ühevärviline pind smoke-kontrolli jaoks.';

function form(token, files, alts = {}) {
  const fd = new FormData();
  if (token) fd.append('_csrf', token);
  for (const [n, alt] of Object.entries(alts)) fd.append(`alt_${n}`, alt);
  for (const [n, { buf, name, type }] of Object.entries(files)) fd.append(`image_${n}`, new Blob([buf], { type }), name);
  return fd;
}
const jpg = (buf = bigJpeg, name = 'a.jpg') => ({ buf, name, type: 'image/jpeg' });

await login(c);
let r = await c.req(`/admin/expeditions/${exp.id}/edit`);
const token = tokenOf(r.body);
check(
  'Edit page lists the 3 seed images with srcset',
  r.status === 200 &&
    (r.body.match(/class="thumb"/g) ?? []).length === 3 &&
    r.body.includes('/images/expeditions/02-exp-vents-800.webp 800w, /images/expeditions/02-exp-vents-1600.webp 1600w'),
  `${r.status}`
);
const url = `/admin/expeditions/${exp.id}/images`;

r = await c.req(url, {
  method: 'POST',
  multipart: form(token, { 1: jpg(), 2: { buf: smallPng, name: 'b.png', type: 'image/png' } }, { 1: ALT, 2: ALT }),
});
let rows = imagesOf();
const up = rows.filter((i) => i.source === 'upload');
check(
  'Upload 2 images -> 303 + 2 rows with alt and next sort numbers',
  r.status === 303 && up.length === 2 && up[0].alt === ALT && up[0].sort === 3 && up[1].sort === 4,
  `${r.status}, uploads ${up.length}, sorts ${up.map((i) => i.sort)}`
);
check(
  '1800 px JPEG -> WebP at 800 + 1600; 600 px PNG -> only 600 (never upscaled)',
  up[0]?.widths === '800,1600' && up[1]?.widths === '600',
  `widths ${up.map((i) => i.widths).join(' | ')}`
);
const files = filesOnDisk();
const meta1600 = files.length ? await sharp(fs.readFileSync(path.join(uploadDir, `${up[0].file}-1600.webp`))).metadata() : {};
check(
  '...files exist on disk and are real WebP at the stated width',
  files.length === 3 && meta1600.format === 'webp' && meta1600.width === 1600,
  `${files.length} files, ${meta1600.format} ${meta1600.width}px`
);
r = await c.req(`/uploads/expeditions/${up[0].file}-800.webp`);
check('...and are served under /uploads', r.status === 200, `${r.status}`);

const before = imagesOf().length;
const fake = jpg(Buffer.from('this is not a picture, just text '.repeat(20)), 'fake.jpg');
r = await c.req(url, { method: 'POST', multipart: form(token, { 1: fake }, { 1: ALT }) });
check(
  'Non-image renamed to .jpg -> 422 + no row, no file',
  r.status === 422 && imagesOf().length === before && filesOnDisk().length === 3 && r.body.includes('ei ole JPEG-, PNG- ega WebP-pilt'),
  `${r.status}, rows ${before}->${imagesOf().length}`
);

const tooBig = jpg(Buffer.concat([bigJpeg, Buffer.alloc(8 * 1024 * 1024)]), 'big.jpg');
r = await c.req(url, { method: 'POST', multipart: form(token, { 1: tooBig }, { 1: ALT }) });
check('File over 8 MB -> 413 + no row', r.status === 413 && imagesOf().length === before && r.body.includes('kuni 8 MB'), `${r.status}`);

r = await c.req(url, { method: 'POST', multipart: form(token, { 1: jpg() }, { 1: '' }) });
check('Image without alt text -> 422 + no row', r.status === 422 && imagesOf().length === before && r.body.includes('Kirjuta pildi kirjeldus'), `${r.status}`);

r = await c.req(url, { method: 'POST', multipart: form(null, { 1: jpg() }, { 1: ALT }) });
check('Upload without CSRF token -> 403 + no row', r.status === 403 && imagesOf().length === before, `${r.status}`);

// A multipart form aimed at any other route must not slip past the CSRF check.
r = await c.req(`/admin/expeditions/${exp.id}/delete`, { method: 'POST', multipart: form(null, {}, { 1: ALT }) });
const stillThere = Boolean(db.prepare('SELECT 1 FROM expeditions WHERE id = ?').get(exp.id));
check('Multipart POST to delete without token -> 403 + expedition kept', r.status === 403 && stillThere, `${r.status}`);

rows = imagesOf();
const last = rows.at(-1);
const move = (direction, tok = token) =>
  c.req(`/admin/expeditions/${exp.id}/images/${last.id}/move`, { method: 'POST', form: tok ? { _csrf: tok, direction } : { direction } });
r = await move('up');
rows = imagesOf();
check(
  'Move last image up -> it is second to last, sorts renumbered',
  r.status === 303 && rows.at(-2).id === last.id && rows.map((i) => i.sort).join() === '0,1,2,3,4',
  `${r.status}, sorts ${rows.map((i) => i.sort)}`
);
r = await move('down', null);
check('Move without CSRF token -> 403 + order unchanged', r.status === 403 && imagesOf().at(-2).id === last.id, `${r.status}`);

const altUrl = `/admin/expeditions/${exp.id}/images/${last.id}/alt`;
r = await c.req(altUrl, { method: 'POST', form: { _csrf: token, alt: 'lühike' } });
check('Alt text too short -> 422 + unchanged', r.status === 422 && imagesOf().find((i) => i.id === last.id).alt === ALT, `${r.status}`);
r = await c.req(altUrl, { method: 'POST', form: { alt: 'Uus kirjeldus, mis on piisavalt pikk.' } });
check('Alt change without CSRF token -> 403', r.status === 403, `${r.status}`);

const delUrl = `/admin/expeditions/${exp.id}/images/${last.id}/delete`;
r = await c.req(delUrl, { method: 'POST', form: {} });
check('Remove image without CSRF token -> 403 + kept', r.status === 403 && imagesOf().some((i) => i.id === last.id), `${r.status}`);
r = await c.req(delUrl, { method: 'POST', form: { _csrf: token } });
check(
  'Remove uploaded image -> row and its file gone',
  r.status === 303 && !imagesOf().some((i) => i.id === last.id) && filesOnDisk().length === 2,
  `${r.status}, files on disk ${filesOnDisk().length}`
);

// Deleting a whole expedition removes its uploaded files too.
const other = db.prepare("SELECT id FROM expeditions WHERE slug != 'mustad-suitsetajad' LIMIT 1").get();
await c.req(`/admin/expeditions/${other.id}/images`, { method: 'POST', multipart: form(token, { 1: jpg() }, { 1: ALT }) });
const filesBefore = filesOnDisk().length;
r = await c.req(`/admin/expeditions/${other.id}/delete`, { method: 'POST', form: { _csrf: token } });
check(
  'Delete expedition -> its image rows and uploaded files are gone',
  r.status === 303 && filesBefore === 4 && filesOnDisk().length === 2 && imagesOf(other.id).length === 0,
  `${r.status}, files ${filesBefore}->${filesOnDisk().length}`
);

stop();
finish();
