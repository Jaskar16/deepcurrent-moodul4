// Expedition image upload, alt text, reorder and remove. Each test() starts its own app, DB and uploads folder.
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { startTestApp, client, tokenOf, check, login } from './helpers.js';

const solid = (w, h, format) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 10, g: 90, b: 110 } } })[format]().toBuffer();
const bigJpeg = await solid(1800, 1200, 'jpeg');
const smallPng = await solid(600, 400, 'png');
const ALT = 'Testpilt: türkiissinine ühevärviline pind smoke-kontrolli jaoks.';
const jpg = (buf = bigJpeg, name = 'a.jpg') => ({ buf, name, type: 'image/jpeg' });

function form(token, files, alts = {}) {
  const fd = new FormData();
  if (token) fd.append('_csrf', token);
  for (const [n, alt] of Object.entries(alts)) fd.append(`alt_${n}`, alt);
  for (const [n, { buf, name, type }] of Object.entries(files)) fd.append(`image_${n}`, new Blob([buf], { type }), name);
  return fd;
}

async function setup(t) {
  const app = await startTestApp(t);
  const c = client(app.base);
  await login(c);
  const exp = app.db.prepare("SELECT id FROM expeditions WHERE slug = 'mustad-suitsetajad'").get();
  const r = await c.req(`/admin/expeditions/${exp.id}/edit`);
  const uploadDir = path.join(app.dir, 'uploads', 'expeditions');
  return {
    ...app,
    c,
    exp,
    editPage: r,
    token: tokenOf(r.body),
    url: `/admin/expeditions/${exp.id}/images`,
    imagesOf: (id = exp.id) => app.db.prepare('SELECT * FROM expedition_images WHERE expedition_id = ? ORDER BY sort, id').all(id),
    filesOnDisk: () => (fs.existsSync(uploadDir) ? fs.readdirSync(uploadDir).sort() : []),
    uploadDir,
  };
}

test('edit page lists the seed images with srcset', async (t) => {
  const s = await setup(t);
  const r = s.editPage;
  await check(t, 'Edit page lists the 3 seed images with srcset',
    r.status === 200 && (r.body.match(/class="thumb"/g) ?? []).length === 3 &&
      r.body.includes('/images/expeditions/02-exp-vents-800.webp 800w, /images/expeditions/02-exp-vents-1600.webp 1600w'),
    `${r.status}`);
});

test('upload 2 images: rows, widths, WebP files, served', async (t) => {
  const s = await setup(t);
  const r = await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: jpg(), 2: { buf: smallPng, name: 'b.png', type: 'image/png' } }, { 1: ALT, 2: ALT }) });
  const up = s.imagesOf().filter((i) => i.source === 'upload');
  await check(t, 'Upload 2 images -> 303 + 2 rows with alt and next sort numbers',
    r.status === 303 && up.length === 2 && up[0].alt === ALT && up[0].sort === 3 && up[1].sort === 4, `${r.status}, uploads ${up.length}, sorts ${up.map((i) => i.sort)}`);
  await check(t, '1800 px JPEG -> WebP at 800 + 1600; 600 px PNG -> only 600 (never upscaled)',
    up[0]?.widths === '800,1600' && up[1]?.widths === '600', `widths ${up.map((i) => i.widths).join(' | ')}`);
  const files = s.filesOnDisk();
  const f1600 = up[0] && path.join(s.uploadDir, `${up[0].file}-1600.webp`);
  const meta = f1600 && fs.existsSync(f1600) ? await sharp(fs.readFileSync(f1600)).metadata() : {};
  await check(t, '...files exist on disk and are real WebP at the stated width', files.length === 3 && meta.format === 'webp' && meta.width === 1600, `${files.length} files, ${meta.format} ${meta.width}px`);
  const served = up[0] ? await s.c.req(`/uploads/expeditions/${up[0].file}-800.webp`) : { status: 'no upload' };
  await check(t, '...and are served under /uploads', served.status === 200, `${served.status}`);
});

test('bad uploads are refused and save nothing', async (t) => {
  const s = await setup(t);
  const before = s.imagesOf().length;
  const fake = jpg(Buffer.from('this is not a picture, just text '.repeat(20)), 'fake.jpg');
  let r = await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: fake }, { 1: ALT }) });
  await check(t, 'Non-image renamed to .jpg -> 422 + no row, no file',
    r.status === 422 && s.imagesOf().length === before && s.filesOnDisk().length === 0 && r.body.includes('ei ole JPEG-, PNG- ega WebP-pilt'), `${r.status}, rows ${before}->${s.imagesOf().length}`);
  const tooBig = jpg(Buffer.concat([bigJpeg, Buffer.alloc(8 * 1024 * 1024)]), 'big.jpg');
  r = await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: tooBig }, { 1: ALT }) });
  await check(t, 'File over 8 MB -> 413 + no row', r.status === 413 && s.imagesOf().length === before && r.body.includes('kuni 8 MB'), `${r.status}`);
  r = await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: jpg() }, { 1: '' }) });
  await check(t, 'Image without alt text -> 422 + no row', r.status === 422 && s.imagesOf().length === before && r.body.includes('Kirjuta pildi kirjeldus'), `${r.status}`);
  r = await s.c.req(s.url, { method: 'POST', multipart: form(null, { 1: jpg() }, { 1: ALT }) });
  await check(t, 'Upload without CSRF token -> 403 + no row', r.status === 403 && s.imagesOf().length === before, `${r.status}`);
});

test('a multipart POST to another route still needs the CSRF token', async (t) => {
  const s = await setup(t);
  const r = await s.c.req(`/admin/expeditions/${s.exp.id}/delete`, { method: 'POST', multipart: form(null, {}, { 1: ALT }) });
  const stillThere = Boolean(s.db.prepare('SELECT 1 FROM expeditions WHERE id = ?').get(s.exp.id));
  await check(t, 'Multipart POST to delete without token -> 403 + expedition kept', r.status === 403 && stillThere, `${r.status}`);
});

test('move, alt text and remove of an uploaded image', async (t) => {
  const s = await setup(t);
  await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: jpg(), 2: { buf: smallPng, name: 'b.png', type: 'image/png' } }, { 1: ALT, 2: ALT }) });
  let rows = s.imagesOf();
  const last = rows.at(-1);
  const move = (direction, tok = s.token) =>
    s.c.req(`/admin/expeditions/${s.exp.id}/images/${last?.id}/move`, { method: 'POST', form: tok ? { _csrf: tok, direction } : { direction } });
  let r = await move('up');
  rows = s.imagesOf();
  await check(t, 'Move last image up -> it is second to last, sorts renumbered',
    r.status === 303 && rows.at(-2)?.id === last?.id && rows.map((i) => i.sort).join() === '0,1,2,3,4', `${r.status}, sorts ${rows.map((i) => i.sort)}`);
  r = await move('down', null);
  await check(t, 'Move without CSRF token -> 403 + order unchanged', r.status === 403 && s.imagesOf().at(-2)?.id === last?.id, `${r.status}`);

  const altUrl = `/admin/expeditions/${s.exp.id}/images/${last?.id}/alt`;
  r = await s.c.req(altUrl, { method: 'POST', form: { _csrf: s.token, alt: 'lühike' } });
  await check(t, 'Alt text too short -> 422 + unchanged', r.status === 422 && s.imagesOf().find((i) => i.id === last?.id)?.alt === ALT, `${r.status}`);
  r = await s.c.req(altUrl, { method: 'POST', form: { alt: 'Uus kirjeldus, mis on piisavalt pikk.' } });
  await check(t, 'Alt change without CSRF token -> 403', r.status === 403, `${r.status}`);

  const delUrl = `/admin/expeditions/${s.exp.id}/images/${last?.id}/delete`;
  r = await s.c.req(delUrl, { method: 'POST', form: {} });
  await check(t, 'Remove image without CSRF token -> 403 + kept', r.status === 403 && s.imagesOf().some((i) => i.id === last?.id), `${r.status}`);
  r = await s.c.req(delUrl, { method: 'POST', form: { _csrf: s.token } });
  await check(t, 'Remove uploaded image -> row and its file gone',
    r.status === 303 && !s.imagesOf().some((i) => i.id === last?.id) && s.filesOnDisk().length === 2, `${r.status}, files on disk ${s.filesOnDisk().length}`);
});

test('deleting an expedition removes its uploaded files', async (t) => {
  const s = await setup(t);
  const other = s.db.prepare("SELECT id FROM expeditions WHERE slug != 'mustad-suitsetajad' LIMIT 1").get();
  await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: jpg() }, { 1: ALT }) }); // kept: other expedition
  await s.c.req(`/admin/expeditions/${other.id}/images`, { method: 'POST', multipart: form(s.token, { 1: jpg() }, { 1: ALT }) });
  const filesBefore = s.filesOnDisk().length;
  const r = await s.c.req(`/admin/expeditions/${other.id}/delete`, { method: 'POST', form: { _csrf: s.token } });
  await check(t, 'Delete expedition -> its image rows and uploaded files are gone',
    r.status === 303 && filesBefore === 4 && s.filesOnDisk().length === 2 && s.imagesOf(other.id).length === 0, `${r.status}, files ${filesBefore}->${s.filesOnDisk().length}`);
});

// Codex review M4 + QA observation: images of an unpublished expedition were reachable by URL.
// Now: used only by unpublished expeditions -> 404 for visitors, 200 + private/no-store for an admin;
// used by at least one published expedition -> public as before. Seed files are made here as fixtures
// (a clean clone has none) and removed afterwards.
test('images of an unpublished expedition: 404 for visitors, admin only; published ones unchanged', async (t) => {
  const s = await setup(t);
  const seedDir = fileURLToPath(new URL('../public/images/expeditions/', import.meta.url));
  fs.mkdirSync(seedDir, { recursive: true });
  const tag = Math.random().toString(16).slice(2, 10);
  const privateStem = `test-private-${tag}`;
  const sharedStem = `test-shared-${tag}`;
  const fixture = await solid(800, 533, 'webp');
  const seedFiles = [privateStem, sharedStem].map((stem) => path.join(seedDir, `${stem}-800.webp`));
  for (const f of seedFiles) fs.writeFileSync(f, fixture);
  t.after(() => seedFiles.forEach((f) => fs.rmSync(f, { force: true })));
  const other = s.db.prepare("SELECT id FROM expeditions WHERE slug != 'mustad-suitsetajad' AND published = 1").get();
  const addSeed = s.db.prepare("INSERT INTO expedition_images (expedition_id, file, alt, sort, source, widths) VALUES (?, ?, 'Testpilt', 9, 'seed', '800')");
  addSeed.run(s.exp.id, privateStem);
  addSeed.run(s.exp.id, sharedStem);
  addSeed.run(other.id, sharedStem); // also used by a published expedition -> stays public

  let r = await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: jpg() }, { 1: ALT }) });
  const up = s.imagesOf().find((i) => i.source === 'upload');
  const urls = { upload: `/uploads/expeditions/${up?.file}-800.webp`, seed: `/images/expeditions/${privateStem}-800.webp`, shared: `/images/expeditions/${sharedStem}-800.webp` };
  const anon = (p) => fetch(s.base + p, { redirect: 'manual' });
  const admin = (p) => fetch(s.base + p, { redirect: 'manual', headers: { cookie: s.c.cookie } });

  const pubBefore = {};
  for (const [k, u] of Object.entries(urls)) pubBefore[k] = await anon(u);
  await check(t, 'Published: upload + seed + shared images are 200 for visitors',
    r.status === 303 && Object.values(pubBefore).every((x) => x.status === 200), Object.entries(pubBefore).map(([k, x]) => `${k} ${x.status}`).join(', '));
  const cacheBefore = pubBefore.upload.headers.get('cache-control');

  s.db.prepare('UPDATE expeditions SET published = 0 WHERE id = ?').run(s.exp.id);
  const a1 = await anon(urls.upload);
  const a2 = await anon(urls.seed);
  await check(t, 'Unpublished: uploaded and seed image -> 404 for visitors', a1.status === 404 && a2.status === 404, `upload ${a1.status}, seed ${a2.status}`);
  const a3 = await anon(urls.shared);
  await check(t, 'A seed file also used by a published expedition stays 200', a3.status === 200, `${a3.status}`);
  const b1 = await admin(urls.upload);
  const b2 = await admin(urls.seed);
  await check(t, 'Unpublished: admin gets both (200) with Cache-Control private, no-store',
    b1.status === 200 && b2.status === 200 && b1.headers.get('cache-control') === 'private, no-store' && b2.headers.get('cache-control') === 'private, no-store',
    `${b1.status} ${b1.headers.get('cache-control')} / ${b2.status} ${b2.headers.get('cache-control')}`);
  const edit = await s.c.req(`/admin/expeditions/${s.exp.id}/edit`);
  await check(t, 'Admin edit page still shows the images', edit.status === 200 && edit.body.includes(urls.upload) && edit.body.includes(urls.seed), `${edit.status}`);
  const tricks = [urls.seed.toUpperCase(), urls.seed.replace('/images/', '/Images/'), `${urls.seed}.`, urls.seed.replace(`${privateStem}-`, `${privateStem}%2D`),
    urls.upload.replace('/uploads/', '/uploads//'), urls.upload.replace('/expeditions/', '/expeditions/./'), urls.seed.replace('/expeditions/', '%5Cexpeditions%5C')];
  const trickStatus = [];
  for (const u of tricks) trickStatus.push((await anon(u)).status);
  await check(t, 'Other spellings of the same file (case, trailing dot, %2D, //, ./, backslash) never return it to visitors',
    trickStatus.every((x) => x !== 200), tricks.map((u, i) => `${u} ${trickStatus[i]}`).join(' | '));

  s.db.prepare('UPDATE expeditions SET published = 1 WHERE id = ?').run(s.exp.id);
  const c1 = await anon(urls.upload);
  await check(t, 'Re-published: 200 again with the same Cache-Control as before', c1.status === 200 && c1.headers.get('cache-control') === cacheBefore,
    `${c1.status} ${c1.headers.get('cache-control')} vs ${cacheBefore}`);
});

// Codex review M4 (medium): when the 2nd file of a batch failed during processing, the 1st one was
// already saved (row + files). The 2nd file here passes the first checks (real JPEG magic bytes, readable
// header, wide enough) and only fails while sharp decodes it, like the real bug.
test('a batch where the 2nd file fails during processing saves nothing (no row, no file)', async (t) => {
  const s = await setup(t);
  const truncated = bigJpeg.subarray(0, Math.floor(bigJpeg.length / 3));
  const meta = await sharp(truncated).metadata();
  await check(t, 'Fixture: the cut JPEG has JPEG magic bytes and a readable 1800 px header',
    truncated[0] === 0xff && truncated[1] === 0xd8 && meta.width === 1800, `${meta.format} ${meta.width}`);
  const rowsBefore = s.imagesOf().length;
  const allFiles = () => {
    const out = [];
    const walk = (d) => fs.existsSync(d) && fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : out.push(e.name)));
    walk(path.join(s.dir, 'uploads'));
    return out;
  };
  const r = await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: jpg(), 2: jpg(truncated, 'cut.jpg') }, { 1: ALT, 2: ALT }) });
  const rowsAfter = s.imagesOf().length;
  const files = allFiles();
  await check(t, 'Batch of 2, 2nd fails while processing -> 422 with the processing message', r.status === 422 && r.body.includes('Pilti ei õnnestunud töödelda'), `${r.status}`);
  await check(t, '...0 new rows', rowsAfter === rowsBefore, `${rowsBefore} -> ${rowsAfter}`);
  await check(t, '...0 files anywhere under uploads (final folder and staging)', files.length === 0, files.join(', '));
  // The same good file alone still works (the cleanup did not break later uploads).
  const ok = await s.c.req(s.url, { method: 'POST', multipart: form(s.token, { 1: jpg() }, { 1: ALT }) });
  const staged = fs.existsSync(path.join(s.dir, 'uploads', '.staging')) ? fs.readdirSync(path.join(s.dir, 'uploads', '.staging')) : [];
  await check(t, 'Then a good single upload -> 303, 1 row, 2 files in the final folder, staging empty',
    ok.status === 303 && s.imagesOf().length === rowsBefore + 1 && s.filesOnDisk().length === 2 && staged.length === 0,
    `${ok.status}, rows ${s.imagesOf().length}, files ${s.filesOnDisk().length}, staged ${staged.length}`);
});
