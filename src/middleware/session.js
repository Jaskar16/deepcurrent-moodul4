// Session cookie for the admin. httpOnly (no JS access), sameSite=lax (not sent on cross-site POSTs),
// secure in production (HTTPS only).
import session from 'express-session';

export function sessionMiddleware({ secret, isProduction }) {
  return session({
    name: 'dc.sid',
    secret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      maxAge: 2 * 60 * 60 * 1000, // 2 hours
    },
    // [[TODO M4-x: MemoryStore loses sessions on restart and is not for multi-instance hosting.
    // Swap for a SQLite-backed store before public hosting.]]
  });
}
