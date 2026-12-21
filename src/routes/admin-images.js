// Image routes for one expedition: upload (up to 3 files at once, each with alt text), change alt text,
// move up/down, remove. Registered on the expeditions router, so :id is already loaded and the admin
// is logged in. Multipart bodies are parsed here, and the CSRF check runs right after the parse.
import multer from 'multer';
import { altSchema } from '../validation.js';
import { csrfProtection } from '../middleware/csrf.js';
import { MAX_UPLOAD_BYTES, ImageError, sniffImageType } from '../lib/images.js';

const SLOTS = [1, 2, 3];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: SLOTS.length, fields: 10, parts: 14, fieldSize: 10_000 },
}).fields(SLOTS.map((n) => ({ name: `image_${n}`, maxCount: 1 })));

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: 'Fail on liiga suur: üks pilt võib olla kuni 8 MB.',
  LIMIT_FILE_COUNT: 'Korraga saab lisada kuni 3 pilti.',
  LIMIT_UNEXPECTED_FILE: 'Korraga saab lisada kuni 3 pilti.',
};

// Path of the upload form; app.js lets it through the global CSRF check because the token
// is inside the multipart body, which is only readable after multer. The check runs below.
export const UPLOAD_PATH = /^\/admin\/expeditions\/\d+\/images$/;

export function registerImageRoutes(router, { images, renderEdit }) {
  const imageId = (req) => (/^\d+$/.test(req.params.imageId) ? Number(req.params.imageId) : 0);

  router.post('/expeditions/:id/images', (req, res, next) => {
    upload(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 422;
        // The token could not be read from a cut-off body: still refuse unless it was valid.
        return csrfProtection(req, res, (csrfErr) => {
          if (csrfErr) return next(csrfErr);
          renderEdit(res, status, req.expedition, {
            uploadError: MULTER_MESSAGES[err.code] ?? 'Faili üleslaadimine ebaõnnestus.',
          });
        });
      }
      if (err) return next(err);
      csrfProtection(req, res, (csrfErr) => (csrfErr ? next(csrfErr) : handleUpload(req, res, next)));
    });
  });

  async function handleUpload(req, res, next) {
    const uploadErrors = {};
    const altValues = {};
    const toAdd = [];
    for (const n of SLOTS) {
      const file = req.files?.[`image_${n}`]?.[0];
      const altRaw = typeof req.body[`alt_${n}`] === 'string' ? req.body[`alt_${n}`] : '';
      altValues[n] = altRaw;
      if (!file && !altRaw.trim()) continue;
      if (!file) {
        uploadErrors[n] = 'Vali pildifail või tühjenda kirjelduse väli.';
        continue;
      }
      if (!sniffImageType(file.buffer)) {
        uploadErrors[n] = 'See fail ei ole JPEG-, PNG- ega WebP-pilt.';
        continue;
      }
      const alt = altSchema.safeParse(altRaw);
      if (!alt.success) {
        uploadErrors[n] = alt.error.issues[0].message;
        continue;
      }
      toAdd.push({ n, buffer: file.buffer, alt: alt.data });
    }
    if (!toAdd.length && !Object.keys(uploadErrors).length) {
      uploadErrors[1] = 'Vali vähemalt üks pilt.';
    }
    // All or nothing: one bad slot means no file is saved, and the typed alt texts stay in the form.
    if (Object.keys(uploadErrors).length) {
      return renderEdit(res, 422, req.expedition, { uploadErrors, altValues });
    }
    try {
      await images.addImages(req.expedition.id, toAdd); // all files and rows, or none (src/lib/images.js)
    } catch (e) {
      if (e instanceof ImageError) return renderEdit(res, 422, req.expedition, { uploadError: e.message, altValues });
      return next(e);
    }
    req.session.flash = toAdd.length === 1 ? 'Pilt on lisatud.' : `${toAdd.length} pilti on lisatud.`;
    res.redirect(303, `/admin/expeditions/${req.expedition.id}/edit#pildid`);
  }

  router.post('/expeditions/:id/images/:imageId/alt', (req, res) => {
    const alt = altSchema.safeParse(req.body?.alt ?? '');
    if (!alt.success) {
      return renderEdit(res, 422, req.expedition, { altErrors: { [imageId(req)]: alt.error.issues[0].message } });
    }
    images.setAlt(req.expedition.id, imageId(req), alt.data);
    req.session.flash = 'Pildi kirjeldus on salvestatud.';
    res.redirect(303, `/admin/expeditions/${req.expedition.id}/edit#pildid`);
  });

  router.post('/expeditions/:id/images/:imageId/move', (req, res) => {
    const direction = req.body?.direction === 'up' ? 'up' : 'down';
    images.move(req.expedition.id, imageId(req), direction);
    res.redirect(303, `/admin/expeditions/${req.expedition.id}/edit#pildid`);
  });

  router.post('/expeditions/:id/images/:imageId/delete', async (req, res) => {
    const removed = await images.removeImage(req.expedition.id, imageId(req));
    req.session.flash = removed ? 'Pilt on eemaldatud.' : 'Seda pilti ei leitud.';
    res.redirect(303, `/admin/expeditions/${req.expedition.id}/edit#pildid`);
  });
}
