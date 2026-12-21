// Criterion 5: uploads (admin only, /admin/expeditions/:id/images).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { startApp } from './lib.js';

let app, admin;
before(async () => { app = await startApp(); admin = app.client({ ip: '10.5.0.1' }); await admin.login(); });
after(async () => { await app.stop(); });

const ALT = 'A valid alternative text for QA';
const png = (w = 900, h = 600) => sharp({ create: { width: w, height: h, channels: 3, background: '#357' } }).png().toBuffer();
const jpg = (w = 900, h = 600, extra) => { let s = sharp({ create: { width: w, height: h, channels: 3, background: '#753' } }); if (extra) s = s.withExif(extra); return s.jpeg().toBuffer(); };
const webp = (w = 900, h = 600) => sharp({ create: { width: w, height: h, channels: 3, background: '#573' } }).webp().toBuffer();

async function upload(files, { id = 1, alts = [], extra = {}, token } = {}) {
  const fd = new FormData();
  fd.append('_csrf', token ?? await admin.token(`/admin/expeditions/${id}/edit`));
  files.forEach((f, i) => {
    if (!f) return;
    fd.append(`image_${i + 1}`, new Blob([f.data], { type: f.type ?? 'image/png' }), f.name ?? `f${i}.png`);
    fd.append(`alt_${i + 1}`, alts[i] ?? ALT);
  });
  for (const [k, v] of Object.entries(extra)) fd.append(k, v);
  return admin.req('POST', `/admin/expeditions/${id}/images`, { body: fd });
}
const uploadedFiles = () => { const d = path.join(app.uploads, 'expeditions'); return fs.existsSync(d) ? fs.readdirSync(d) : []; };
const imgCount = () => { const db = app.db(); const n = db.prepare("SELECT COUNT(*) n FROM expedition_images WHERE source = 'upload'").get().n; db.close(); return n; };

test('C5.1 good state: PNG, JPEG, WebP are accepted, re-encoded to WebP copies with random names', async () => {
  const before = imgCount();
  for (const [name, data, type] of [['a.png', await png(), 'image/png'], ['b.jpg', await jpg(), 'image/jpeg'], ['c.webp', await webp(), 'image/webp']]) {
    const r = await upload([{ data, name, type }]);
    assert.equal(r.status, 303, `${name}: ${r.text.slice(0, 200)}`);
  }
  assert.equal(imgCount(), before + 3);
  const files = uploadedFiles();
  assert.ok(files.length >= 3, `files: ${files.join(',')}`);
  for (const f of files) assert.match(f, /^[0-9a-f]{16,}-(800|900|1600)\.webp$/, `file name not random/safe: ${f}`);
  for (const f of files) assert.ok(!/^[abc]\./.test(f) && !f.includes('png') && !f.includes('jpg'));
});

test('C5.2 served uploads: image/webp, nosniff, real RIFF/WEBP bytes, immutable of user content (no original bytes)', async () => {
  const f = uploadedFiles()[0];
  const res = await fetch(`${app.base}/uploads/expeditions/${f}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/webp');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP');
});

const REFUSED = {
  'SVG with script named .png': { data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>'), name: 'x.png', type: 'image/png' },
  'SVG named .jpg with image/jpeg': { data: Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), name: 'x.jpg', type: 'image/jpeg' },
  'HTML named .jpg': { data: Buffer.from('<!doctype html><html><script>alert(1)</script></html>'.padEnd(200, ' ')), name: 'x.jpg', type: 'image/jpeg' },
  'text named .png': { data: Buffer.from('hello world this is not an image at all, honest'), name: 'x.png', type: 'image/png' },
  'PHP named .webp': { data: Buffer.from('<?php system($_GET["c"]); ?>'.padEnd(100, ' ')), name: 'shell.php.webp', type: 'image/webp' },
  'GIF (not allowed type)': { data: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), name: 'x.gif', type: 'image/gif' },
  'empty file': { data: Buffer.alloc(0), name: 'x.png', type: 'image/png' },
  '4 bytes': { data: Buffer.from([0xff, 0xd8, 0xff, 0xe0]), name: 'x.jpg', type: 'image/jpeg' },
  'JPEG magic then HTML': { data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('<script>alert(1)</script>'.padEnd(300, ' '))]), name: 'x.jpg', type: 'image/jpeg' },
  'PNG magic then garbage': { data: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('<script>alert(1)</script>'.padEnd(300, ' '))]), name: 'x.png', type: 'image/png' },
  'RIFF/WEBP magic then garbage': { data: Buffer.concat([Buffer.from('RIFF\x10\x00\x00\x00WEBP'), Buffer.from('<script>alert(1)</script>'.padEnd(100, ' '))]), name: 'x.webp', type: 'image/webp' },
  'ZIP': { data: Buffer.concat([Buffer.from('PK\x03\x04'), Buffer.alloc(200)]), name: 'x.png', type: 'image/png' },
  'EXE (MZ)': { data: Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]), name: 'x.png', type: 'image/png' },
};
for (const [label, file] of Object.entries(REFUSED)) {
  test(`C5.3 refused: ${label} (422, nothing saved, no 500)`, async () => {
    const files0 = uploadedFiles().length; const n0 = imgCount();
    const r = await upload([file]);
    assert.equal(r.status, 422, `status ${r.status}`);
    assert.doesNotMatch(r.text.slice(0, 20000), /SqliteError|Error: |\bat .*:\d+:\d+/);
    assert.equal(uploadedFiles().length, files0);
    assert.equal(imgCount(), n0);
  });
}

test('C5.4 a valid image with a hostile extension / content-type is judged by content: .svg/.html/.php names with PNG bytes are re-encoded safely', async () => {
  const p = await png();
  for (const name of ['evil.svg', 'evil.html', 'evil.php', 'evil.png.exe', 'evil']) {
    const r = await upload([{ data: p, name, type: 'text/html' }]);
    assert.equal(r.status, 303, `${name} → ${r.status}`);
  }
  for (const f of uploadedFiles()) assert.match(f, /\.webp$/);
});

test('C5.5 filename traversal in the multipart filename never writes outside the uploads folder and is never used', async () => {
  const before = fs.readdirSync(app.dir);
  const names = ['../../../../evil.png', '..\\..\\..\\evil.png', '/etc/passwd.png', 'C:\\Windows\\evil.png', 'a/b/c.png', '%2e%2e%2fevil.png', 'x\u0000.png'.replace('\u0000', '')];
  for (const name of names) {
    const r = await upload([{ data: await png(), name }]);
    assert.ok([303, 422].includes(r.status), `${name} → ${r.status}`);
  }
  assert.deepEqual(fs.readdirSync(app.dir).sort(), before.sort(), 'no new entries next to the uploads folder');
  assert.ok(!fs.existsSync(path.join(app.dir, 'evil.png')));
  for (const f of uploadedFiles()) assert.match(f, /^[0-9a-f]{16,}-\d+\.webp$/);
});

test('C5.6 size limit: a >8 MB file is refused with 413 and nothing saved', async () => {
  const noise = Buffer.alloc(2200 * 1600 * 3); for (let i = 0; i < noise.length; i += 4) noise.writeUInt32LE((Math.random() * 2 ** 32) >>> 0, i);
  const big = await sharp(noise, { raw: { width: 2200, height: 1600, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
  assert.ok(big.length > 8 * 1024 * 1024, 'fixture is over 8 MB: ' + big.length);
  const n0 = imgCount(); const f0 = uploadedFiles().length;
  const r = await upload([{ data: big, name: 'big.png' }]);
  assert.equal(r.status, 413, `status ${r.status}`);
  assert.match(r.text, /8 MB/);
  assert.equal(imgCount(), n0); assert.equal(uploadedFiles().length, f0);
});

test('C5.7 count limit: 4 files / extra file field → 422 not 500; 3 files at once are accepted', async () => {
  const p = await png();
  const n0 = imgCount();
  const ok = await upload([{ data: p }, { data: p }, { data: p }]);
  assert.equal(ok.status, 303);
  assert.equal(imgCount(), n0 + 3);
  const fd = new FormData();
  fd.append('_csrf', await admin.token('/admin/expeditions/1/edit'));
  for (let i = 1; i <= 4; i++) { fd.append(`image_${i}`, new Blob([p], { type: 'image/png' }), `f${i}.png`); fd.append(`alt_${i}`, ALT); }
  const r = await admin.req('POST', '/admin/expeditions/1/images', { body: fd });
  assert.equal(r.status, 422);
  assert.equal(imgCount(), n0 + 3, 'nothing from the 4-file request saved');
});

test('C5.8 decompression bomb (64 megapixels, tiny file) and tiny images are refused cleanly', async () => {
  const bomb = await sharp({ create: { width: 8000, height: 8000, channels: 3, background: '#000' } }).png({ compressionLevel: 9 }).toBuffer();
  assert.ok(bomb.length < 8 * 1024 * 1024, 'fixture small: ' + bomb.length);
  const n0 = imgCount();
  const r = await upload([{ data: bomb, name: 'bomb.png' }]);
  assert.equal(r.status, 422, `bomb → ${r.status}`);
  const t = await upload([{ data: await png(200, 100), name: 'tiny.png' }]);
  assert.equal(t.status, 422, `tiny → ${t.status}`);
  assert.equal(imgCount(), n0);
  assert.equal((await admin.get('/healthz')).status, 200, 'server still alive');
});

test('C5.9 EXIF/GPS metadata is stripped from the stored copy', async () => {
  const MARK = 'QA-EXIF-MARK-7731';
  const withExif = await jpg(900, 600, { IFD0: { Copyright: MARK, ImageDescription: MARK } });
  assert.ok(withExif.includes(Buffer.from(MARK)), 'fixture carries the mark');
  const before = new Set(uploadedFiles());
  const r = await upload([{ data: withExif, name: 'gps.jpg', type: 'image/jpeg' }]);
  assert.equal(r.status, 303);
  const fresh = uploadedFiles().filter((f) => !before.has(f));
  assert.ok(fresh.length >= 1);
  for (const f of fresh) assert.ok(!fs.readFileSync(path.join(app.uploads, 'expeditions', f)).includes(Buffer.from(MARK)), `${f} still holds EXIF`);
});

test('C5.10 alt text is required with a file, and a wrong expedition id / bad image id is a clean 404/422', async () => {
  const p = await png();
  const r = await upload([{ data: p }], { alts: ['x'] });
  assert.equal(r.status, 422);
  const bad = await upload([{ data: p }], { id: 99999 });
  assert.equal(bad.status, 404);
  const tok = await admin.token('/admin/expeditions/new');
  assert.equal((await admin.post('/admin/expeditions/1/images/abc/delete', { _csrf: tok })).status, 303);
  assert.equal((await admin.post('/admin/expeditions/1/images/99999999/alt', { _csrf: tok, alt: 'ok alt text here' })).status, 303);
});

test('C5.11 an image of expedition A cannot be changed through expedition B\'s URL (IDOR on image ids)', async () => {
  const p = await png();
  await upload([{ data: p }], { id: 2 });
  const db = app.db();
  const img = db.prepare("SELECT id, alt FROM expedition_images WHERE expedition_id = 2 AND source='upload' ORDER BY id DESC LIMIT 1").get();
  db.close();
  const tok = await admin.token('/admin/expeditions/new');
  await admin.post(`/admin/expeditions/3/images/${img.id}/alt`, { _csrf: tok, alt: 'Changed through the wrong expedition' });
  await admin.post(`/admin/expeditions/3/images/${img.id}/delete`, { _csrf: tok });
  const db2 = app.db();
  const after = db2.prepare('SELECT alt FROM expedition_images WHERE id = ?').get(img.id);
  db2.close();
  assert.ok(after, 'image still exists');
  assert.equal(after.alt, img.alt, 'alt unchanged');
});

test('C5.12 removing an uploaded image deletes its files; a seed image\'s shared files stay', async () => {
  const db = app.db();
  const up = db.prepare("SELECT id, expedition_id, file FROM expedition_images WHERE source='upload' ORDER BY id LIMIT 1").get();
  const seed = db.prepare("SELECT id, expedition_id, file FROM expedition_images WHERE source='seed' ORDER BY id LIMIT 1").get();
  db.close();
  const tok = await admin.token('/admin/expeditions/new');
  assert.ok(uploadedFiles().some((f) => f.startsWith(up.file)));
  await admin.post(`/admin/expeditions/${up.expedition_id}/images/${up.id}/delete`, { _csrf: tok });
  assert.ok(!uploadedFiles().some((f) => f.startsWith(up.file)), 'files removed');
  await admin.post(`/admin/expeditions/${seed.expedition_id}/images/${seed.id}/delete`, { _csrf: tok });
  const r = await fetch(`${app.base}/images/expeditions/${seed.file}-800.webp`);
  assert.equal(r.status, 200, 'seed file stays (shared)');
});
