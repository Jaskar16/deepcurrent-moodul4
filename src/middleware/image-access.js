// Expedition images of unpublished expeditions are not public (Codex review M4, QA observation).
// Runs before the static file handlers for /images/expeditions/ (seed files) and /uploads/expeditions/ (uploads):
// - an image file used by at least one published expedition: public, served as before (same URL, same headers);
// - an image file used only by unpublished expeditions: 404 for visitors; a logged-in admin gets it with
//   Cache-Control: private, no-store (the admin edit page shows it);
// - a file no expedition uses (e.g. a seed file not in the DB): unchanged, the static handler decides.
// Only exact lower-case names <stem>-<width>.webp reach the static handler under these folders, so case,
// trailing dots, backslashes or other spellings of the same file on Windows can't skip the check.
import path from 'node:path';

const FOLDER = /^\/(images|uploads)\/expeditions\/(.*)$/i;
const FILE_NAME = /^([a-z0-9]+(?:-[a-z0-9]+)*)-\d+\.webp$/;
const SOURCE = { images: 'seed', uploads: 'upload' };

export function imageAccess(db, { session, notFound }) {
  const owners = db.prepare(`
    SELECT COUNT(*) AS n, COALESCE(MAX(e.published), 0) AS published
    FROM expedition_images i JOIN expeditions e ON e.id = i.expedition_id
    WHERE i.source = ? AND i.file = ?
  `);
  const findAdmin = db.prepare('SELECT 1 AS ok FROM admins WHERE id = ?');

  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let p;
    try {
      p = decodeURIComponent(req.path);
    } catch {
      return next(); // malformed encoding: the static handler can't map it to a file either
    }
    p = path.posix.normalize(p.replaceAll('\\', '/'));
    const m = FOLDER.exec(p);
    if (!m) return next();
    const name = FILE_NAME.exec(m[2]);
    const exact = p.startsWith('/images/expeditions/') || p.startsWith('/uploads/expeditions/');
    if (!name || !exact) return notFound(req, res);

    const { n, published } = owners.get(SOURCE[m[1].toLowerCase()], name[1]);
    if (n === 0 || published) return next();

    // Only unpublished expeditions use this file: admins only, never stored by a cache.
    session(req, res, (err) => {
      if (err) return next(err);
      const adminId = req.session?.adminId;
      if (!adminId || !findAdmin.get(adminId)) return notFound(req, res);
      res.set('Cache-Control', 'private, no-store');
      next();
    });
  };
}
