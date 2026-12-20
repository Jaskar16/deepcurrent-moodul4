// Server-side validation schemas (zod). The browser's checks are only a convenience.
import { z } from 'zod';

export const loginSchema = z.object({
  email: z
    .string({ error: 'Kirjuta e-posti aadress.' })
    .trim()
    .min(1, 'Kirjuta e-posti aadress.')
    .max(254, 'E-posti aadress on liiga pikk.')
    .pipe(z.email('Kontrolli e-posti aadressi, näiteks nimi@domeen.ee.')),
  password: z
    .string({ error: 'Kirjuta parool.' })
    .min(1, 'Kirjuta parool.')
    .max(200, 'Parool on liiga pikk.'),
});

// Turns zod issues into { field: 'first message' } for the views.
export function fieldErrors(error) {
  const out = {};
  for (const issue of error.issues) {
    const key = issue.path[0] ?? 'form';
    out[key] ??= issue.message;
  }
  return out;
}
