# DeepCurrent: back-end (moodul 4)

Custom back-end for the DeepCurrent practice exam (variant 1, "Süvamere uurimisjaam").
Stack: Node.js 24, Express 5, Handlebars, SQLite. Why: [`docs/valik.md`](docs/valik.md).

## Required software
- Node.js 24 or newer (includes npm 11). Check with `node -v`.
- Git.
- Nothing else: the database is a SQLite file created by the migrations. `better-sqlite3` ships prebuilt binaries for Windows, macOS and Linux (x64/arm64).

## Install and run
```sh
git clone <repo-url> moodul4
cd moodul4
npm ci
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
# edit .env: set SESSION_SECRET (long random string), ADMIN_EMAIL, ADMIN_PASSWORD
npm run migrate             # creates data/deepcurrent.db and all tables
npm run seed                # 6 expeditions + the admin from .env (password stored as a bcrypt hash)
npm start                   # http://localhost:3000
```
Admin: http://localhost:3000/admin (log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env`).

## Scripts
| Command | Does |
|---|---|
| `npm start` | Starts the server (`src/server.js`) |
| `npm run migrate` | Runs new `migrations/NNN_*.sql` files in order, each in a transaction |
| `npm run seed` | Loads `seed/expeditions.json` and creates/updates the admin; safe to run again |
| `npm run smoke` | Checks the admin security rules (login, CSRF 403, guard, rate limit); exit 1 on any failure |

## Folders
- `migrations/` numbered SQL files (database structure)
- `scripts/` migrate, seed and smoke scripts
- `seed/` expedition data (from the content plan) and image alt texts (draft, not yet approved)
- `src/` app: `app.js` (app factory), `server.js`, `routes/`, `middleware/` (session, CSRF, admin guard), `validation.js`
- `views/` Handlebars layouts and views
- `docs/` stack choice and, later, the guides

## Security (exam rules)
| Rule | Where |
|---|---|
| Passwords hashed (bcrypt, 12 rounds) | `scripts/seed.js`, `src/routes/admin.js` |
| Parameterised queries only | every `db.prepare(...)` uses `?` or `@name` |
| Server-side validation | `src/validation.js` (zod) |
| CSRF on state-changing forms | `src/middleware/csrf.js` (csrf-sync), applied to every POST in `src/app.js` |
| Secrets in `.env` | `src/config.js`; `.env` is in `.gitignore` |

Also: httpOnly + SameSite=Lax session cookie, new session id on login, 5 failed logins per IP per 15 min, security headers (helmet).

## Status
M4-1 (this stage): database, seed, admin login/logout, read-only dashboard. Next: expedition create/edit/delete with images, public pages from module 3, contact and registration forms.
