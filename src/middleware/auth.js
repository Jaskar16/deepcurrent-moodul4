// Guard for /admin/*: no admin in the session means a redirect to the login page.
export function requireAdmin(req, res, next) {
  if (req.session.adminId) return next();
  return res.redirect(303, '/admin/login');
}

// Makes the logged-in admin available to the admin layout.
export function adminLocals(db) {
  const findAdmin = db.prepare('SELECT id, email FROM admins WHERE id = ?');
  return (req, res, next) => {
    if (req.session.adminId) {
      const admin = findAdmin.get(req.session.adminId);
      if (!admin) {
        // Admin was deleted: drop the stale session.
        delete req.session.adminId;
      } else {
        res.locals.admin = admin;
      }
    }
    res.locals.layout = 'admin';
    next();
  };
}
