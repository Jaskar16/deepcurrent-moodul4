// Admin CRUD for expeditions: create, edit, delete (with a confirm step).
// Mounted under /admin after requireAdmin, so every route here needs a logged-in admin,
// and every POST has already passed the CSRF check in app.js.
import express from 'express';
import { validateExpedition, CATEGORIES, DIFFICULTIES } from '../validation.js';
import { uniqueSlug } from '../lib/slug.js';
import { registerImageRoutes } from './admin-images.js';

const FIELDS = [
  'name', 'category', 'short_description', 'description', 'location', 'region', 'coordinates',
  'depth_m', 'duration_days', 'price_eur', 'start_date', 'end_date', 'seats_total', 'seats_free',
  'difficulty', 'featured', 'popular', 'published',
];

// What the form shows after a failed submit: exactly what was typed (as strings), checkboxes as 0/1.
function typedValues(body = {}) {
  const v = {};
  for (const f of FIELDS) v[f] = typeof body[f] === 'string' ? body[f] : '';
  for (const f of ['featured', 'popular', 'published']) v[f] = body[f] === 'on' ? 1 : 0;
  return v;
}

// images (optional): the image service from src/lib/images.js, so the edit page can show the pictures.
export function expeditionRoutes(db, { images } = {}) {
  const router = express.Router();

  const findById = db.prepare('SELECT * FROM expeditions WHERE id = ?');
  const insert = db.prepare(`
    INSERT INTO expeditions (
      name, slug, category, short_description, description, location, region, coordinates,
      depth_m, duration_days, price_eur, start_date, end_date, seats_total, seats_free,
      difficulty, featured, popular, published
    ) VALUES (
      @name, @slug, @category, @short_description, @description, @location, @region, @coordinates,
      @depth_m, @duration_days, @price_eur, @start_date, @end_date, @seats_total, @seats_free,
      @difficulty, @featured, @popular, @published
    )
  `);
  const update = db.prepare(`
    UPDATE expeditions SET
      name = @name, category = @category, short_description = @short_description,
      description = @description, location = @location, region = @region, coordinates = @coordinates,
      depth_m = @depth_m, duration_days = @duration_days, price_eur = @price_eur,
      start_date = @start_date, end_date = @end_date, seats_total = @seats_total, seats_free = @seats_free,
      difficulty = @difficulty, featured = @featured, popular = @popular, published = @published,
      updated_at = datetime('now')
    WHERE id = @id AND (@seats_free_loaded IS NULL OR seats_free = @seats_free_loaded)
  `);
  const countRegistrations = db.prepare('SELECT COUNT(*) AS n FROM registrations WHERE expedition_id = ?');
  const countImages = db.prepare('SELECT COUNT(*) AS n FROM expedition_images WHERE expedition_id = ?');
  const remove = db.prepare('DELETE FROM expeditions WHERE id = ?');

  const formLocals = { categories: CATEGORIES, difficulties: DIFFICULTIES };
  // New wording (not yet approved by the owner): shown when seats changed between opening and saving the form.
  const SEATS_CHANGED = 'Kohtade arv muutus vahepeal (keegi registreerus). Laadi leht uuesti ja kontrolli.';

  // Loads the expedition named in :id or answers 404.
  router.param('id', (req, res, next, id) => {
    const expedition = /^\d+$/.test(id) ? findById.get(Number(id)) : undefined;
    if (!expedition) {
      return res.status(404).render('error', { title: 'Ei leitud', message: 'Sellist ekspeditsiooni ei ole.' });
    }
    req.expedition = expedition;
    next();
  });

  function renderForm(res, view, status, locals) {
    const errors = locals.errors ?? {};
    res.status(status).render(view, { ...formLocals, ...locals, errors, errorCount: Object.keys(errors).length });
  }

  router.get('/expeditions/new', (req, res) => {
    renderForm(res, 'admin/expedition-new', 200, {
      title: 'Uus ekspeditsioon',
      values: { ...typedValues(), published: 1 },
    });
  });

  router.post('/expeditions', (req, res) => {
    const { data, errors } = validateExpedition(req.body ?? {});
    if (errors) {
      return renderForm(res, 'admin/expedition-new', 422, {
        title: 'Uus ekspeditsioon',
        values: typedValues(req.body),
        errors,
      });
    }
    const { lastInsertRowid } = insert.run({ ...data, slug: uniqueSlug(db, data.name) });
    req.session.flash = 'Ekspeditsioon on lisatud. Lisa nüüd pildid.';
    res.redirect(303, `/admin/expeditions/${lastInsertRowid}/edit`);
  });

  // The edit page: expedition form + image list. `extra` carries upload errors etc.
  function renderEdit(res, status, expedition, extra = {}) {
    renderForm(res, 'admin/expedition-edit', status, {
      title: `Muuda: ${expedition.name}`,
      expedition,
      values: expedition,
      // The free seats this form was rendered with; the save only applies if the DB still has this value.
      seatsFreeLoaded: String(expedition.seats_free),
      hasImages: Boolean(images),
      altValues: {},
      ...images?.viewLocals(expedition.id),
      ...extra,
    });
  }

  router.get('/expeditions/:id/edit', (req, res) => {
    const flash = req.session.flash;
    delete req.session.flash;
    renderEdit(res, 200, req.expedition, { flash });
  });

  if (images) registerImageRoutes(router, { images, renderEdit });

  router.post('/expeditions/:id', (req, res) => {
    const { data, errors } = validateExpedition(req.body ?? {});
    // seats_free_loaded (hidden field, always sent by the edit form): the free seats the admin saw.
    // Absent (older clients, scripts) = no check, as before. Present but not a number = never matches.
    const loadedRaw = req.body?.seats_free_loaded;
    const hasLoaded = typeof loadedRaw === 'string';
    const seatsFreeLoaded = !hasLoaded ? null : /^\d{1,6}$/.test(loadedRaw) ? Number(loadedRaw) : -1;
    if (errors) {
      return renderForm(res, 'admin/expedition-edit', 422, {
        title: `Muuda: ${req.expedition.name}`,
        expedition: req.expedition,
        values: typedValues(req.body),
        errors,
        seatsFreeLoaded: hasLoaded ? loadedRaw : undefined, // keep what the form was opened with
        hasImages: Boolean(images),
        altValues: {},
        ...images?.viewLocals(req.expedition.id),
      });
    }
    // The slug stays as it was created, so links to the public page don't break when the name is edited.
    // One statement: the seat check and the write can not be split by a booking in between.
    const { changes } = update.run({ ...data, id: req.expedition.id, seats_free_loaded: seatsFreeLoaded });
    if (changes === 0) {
      // A registration (or another admin) changed seats_free after this form was opened: save nothing,
      // show the typed form again with the current free seats, so a booked seat is never put back silently.
      const current = findById.get(req.expedition.id);
      if (!current) {
        return res.status(404).render('error', { title: 'Ei leitud', message: 'Sellist ekspeditsiooni ei ole.' });
      }
      return renderForm(res, 'admin/expedition-edit', 409, {
        title: `Muuda: ${current.name}`,
        expedition: current,
        values: { ...typedValues(req.body), seats_free: String(current.seats_free) },
        formError: SEATS_CHANGED,
        seatsFreeLoaded: String(current.seats_free),
        hasImages: Boolean(images),
        altValues: {},
        ...images?.viewLocals(current.id),
      });
    }
    req.session.flash = 'Muudatused on salvestatud.';
    res.redirect(303, `/admin/expeditions/${req.expedition.id}/edit`);
  });

  // Step 1 of delete: a confirm page (GET changes nothing).
  router.get('/expeditions/:id/delete', (req, res) => {
    res.render('admin/expedition-delete', {
      title: 'Kustuta ekspeditsioon',
      expedition: req.expedition,
      registrationCount: countRegistrations.get(req.expedition.id).n,
      imageCount: countImages.get(req.expedition.id).n,
    });
  });

  // Step 2: the POST. Blocked while registrations point at the expedition (see defense/why-m4.md).
  router.post('/expeditions/:id/delete', async (req, res) => {
    const registrations = countRegistrations.get(req.expedition.id).n;
    if (registrations > 0) {
      return res.status(409).render('admin/expedition-delete', {
        title: 'Kustuta ekspeditsioon',
        expedition: req.expedition,
        registrationCount: registrations,
      });
    }
    const files = images?.filesOf(req.expedition.id) ?? [];
    remove.run(req.expedition.id); // image rows go with it (ON DELETE CASCADE)
    await images?.removeFiles(files);
    req.session.flash = `„${req.expedition.name}” on kustutatud.`;
    res.redirect(303, '/admin');
  });

  return router;
}
