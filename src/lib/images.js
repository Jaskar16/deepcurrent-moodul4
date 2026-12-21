// Expedition images: checks an upload's real type from its bytes, makes WebP copies with sharp,
// stores the row (alt text + sort order) and serves the data the admin views need.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB per file
export const TARGET_WIDTHS = [800, 1600];
const MAX_PIXELS = 50_000_000; // refuses "decompression bombs" (tiny file, giant image)

// Magic bytes of the formats we accept. The file name and the browser's MIME type are not trusted.
export function sniffImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export class ImageError extends Error {}

export function createImageService({ db, uploadsDir }) {
  const uploadDir = path.join(uploadsDir, 'expeditions');
  // A batch is made here first; files move to uploadDir only when every file of the batch worked.
  // Same disk as uploadDir (rename, not copy); a dot folder, so the /uploads static handler never serves it.
  const stagingDir = path.join(uploadsDir, '.staging');
  const q = {
    list: db.prepare('SELECT * FROM expedition_images WHERE expedition_id = ? ORDER BY sort, id'),
    get: db.prepare('SELECT * FROM expedition_images WHERE id = ? AND expedition_id = ?'),
    nextSort: db.prepare('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM expedition_images WHERE expedition_id = ?'),
    insert: db.prepare(
      `INSERT INTO expedition_images (expedition_id, file, alt, sort, source, widths)
       VALUES (@expedition_id, @file, @alt, @sort, 'upload', @widths)`
    ),
    remove: db.prepare('DELETE FROM expedition_images WHERE id = ?'),
    setSort: db.prepare('UPDATE expedition_images SET sort = ? WHERE id = ?'),
    setAlt: db.prepare('UPDATE expedition_images SET alt = ? WHERE id = ?'),
  };

  function urlOf(img, width) {
    const dir = img.source === 'upload' ? '/uploads/expeditions' : '/images/expeditions';
    return `${dir}/${img.file}-${width}.webp`;
  }

  function withUrls(img) {
    const widths = img.widths.split(',').map(Number);
    return {
      ...img,
      src: urlOf(img, widths[0]),
      srcset: widths.map((w) => `${urlOf(img, w)} ${w}w`).join(', '),
    };
  }

  const fileNames = ({ file, widths }) => widths.split(',').map((w) => `${file}-${w}.webp`);

  // Checks the bytes, then writes <random>-<w>.webp into the staging folder for each target width that
  // is not wider than the original (never upscaled). Returns { file, widths }.
  async function processUpload(buffer) {
    if (!sniffImageType(buffer)) {
      throw new ImageError('See fail ei ole JPEG-, PNG- ega WebP-pilt.');
    }
    let meta;
    try {
      meta = await sharp(buffer, { limitInputPixels: MAX_PIXELS }).metadata();
    } catch {
      throw new ImageError('Pilti ei õnnestunud lugeda. Fail võib olla katki.');
    }
    // EXIF orientation 5-8 = the picture is stored rotated, so width and height swap after rotate().
    const width = meta.orientation >= 5 ? meta.height : meta.width;
    if (!width || width < 400) throw new ImageError('Pilt on liiga väike: laius peab olema vähemalt 400 pikslit.');

    let widths = TARGET_WIDTHS.filter((w) => w <= width);
    if (widths.length === 0) widths = [width];
    const file = crypto.randomBytes(12).toString('hex');
    await fs.mkdir(stagingDir, { recursive: true });
    try {
      for (const w of widths) {
        await sharp(buffer, { limitInputPixels: MAX_PIXELS })
          .rotate() // apply EXIF orientation; metadata (GPS etc.) is dropped by default
          .resize({ width: w, withoutEnlargement: true })
          .webp({ quality: 78 })
          .toFile(path.join(stagingDir, `${file}-${w}.webp`));
      }
    } catch {
      await removeFrom(stagingDir, [{ file, widths: widths.join(',') }]);
      throw new ImageError('Pilti ei õnnestunud töödelda. Proovi teist faili.');
    }
    return { file, widths: widths.join(',') };
  }

  const insertBatch = db.transaction((expeditionId, done) => {
    let sort = q.nextSort.get(expeditionId).n;
    for (const img of done) q.insert.run({ expedition_id: expeditionId, file: img.file, alt: img.alt, sort: sort++, widths: img.widths });
  });

  // All or nothing for one upload batch (items: [{ buffer, alt }]): 1) every file is processed into the
  // staging folder, 2) the files move to uploadDir, 3) all rows are inserted in one transaction.
  // Any failure deletes what this batch wrote (staging + moved files); the transaction leaves no row.
  // A crash in the middle of step 2 can leave unused files behind (README, known limits).
  async function addImages(expeditionId, items) {
    const done = [];
    const moved = [];
    try {
      for (const item of items) done.push({ ...(await processUpload(item.buffer)), alt: item.alt });
      await fs.mkdir(uploadDir, { recursive: true });
      for (const img of done) {
        for (const name of fileNames(img)) {
          await fs.rename(path.join(stagingDir, name), path.join(uploadDir, name));
          moved.push(name);
        }
      }
      insertBatch(expeditionId, done);
    } catch (e) {
      await removeFrom(stagingDir, done);
      for (const name of moved) await fs.rm(path.join(uploadDir, name), { force: true });
      throw e;
    }
  }

  async function removeFrom(dir, rows) {
    for (const img of rows) {
      if (!/^[a-f0-9]{24}$/.test(img.file)) continue;
      for (const name of fileNames(img)) await fs.rm(path.join(dir, name), { force: true });
    }
  }

  // Only uploaded files are deleted from disk; seed images are shared between expeditions.
  async function removeFiles(rows) {
    await removeFrom(uploadDir, rows.filter((img) => img.source === 'upload'));
  }

  async function removeImage(expeditionId, imageId) {
    const img = q.get.get(imageId, expeditionId);
    if (!img) return false;
    q.remove.run(img.id);
    await removeFiles([img]);
    return true;
  }

  // Swaps the image with its neighbour; then renumbers 0..n-1 so the order stays clean.
  const move = db.transaction((expeditionId, imageId, direction) => {
    const list = q.list.all(expeditionId);
    const i = list.findIndex((img) => img.id === imageId);
    const j = direction === 'up' ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= list.length) return false;
    [list[i], list[j]] = [list[j], list[i]];
    list.forEach((img, n) => q.setSort.run(n, img.id));
    return true;
  });

  function setAlt(expeditionId, imageId, alt) {
    const img = q.get.get(imageId, expeditionId);
    if (!img) return false;
    q.setAlt.run(alt, img.id);
    return true;
  }

  return {
    uploadDir,
    viewLocals: (expeditionId) => ({ images: q.list.all(expeditionId).map(withUrls) }),
    filesOf: (expeditionId) => q.list.all(expeditionId),
    addImages,
    removeImage,
    removeFiles,
    move,
    setAlt,
  };
}
