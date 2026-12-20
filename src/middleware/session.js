// Session cookie for the admin. httpOnly (no JS access), sameSite=lax (not sent on cross-site POSTs),
// secure in production (HTTPS only). Sessions are stored in SQLite, so a restart keeps admins logged in.
import session from 'express-session';

export function sessionMiddleware({ secret, isProduction, store }) {
  return session({
    name: 'dc.sid',
    secret,
    store,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      maxAge: 2 * 60 * 60 * 1000, // 2 hours
    },
  });
}
