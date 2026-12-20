// CSRF protection with the synchroniser token pattern (csrf-sync; csurf is deprecated).
// The token lives in the session; every POST/PUT/PATCH/DELETE must send it back
// as the hidden form field _csrf (or the x-csrf-token header). Otherwise: 403.
import { csrfSync } from 'csrf-sync';

const { csrfSynchronisedProtection, generateToken } = csrfSync({
  getTokenFromRequest: (req) => req.body?._csrf ?? req.headers['x-csrf-token'],
});

export { generateToken };

export const csrfProtection = csrfSynchronisedProtection;

// Puts the session's token into the view as {{csrfToken}}. Used only on pages with a form,
// so plain page views don't create a session.
export function csrfLocals(req, res, next) {
  res.locals.csrfToken = generateToken(req);
  next();
}
