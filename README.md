# DeepCurrent: back-end (moodul 4)

Custom back-end for the DeepCurrent practice exam (variant 1, "Süvamere uurimisjaam").
Stack: Node.js 24, Express 5, Handlebars, SQLite. Why: [`docs/valik.md`](docs/valik.md).

## Install guide (clean school PC)

### Required software
| Software | Version | Check | Where |
|---|---|---|---|
| Node.js (includes npm) | 24.12.0 or newer 24.x LTS (npm 11) | `node -v`, `npm -v` | https://nodejs.org (Windows installer, default options) |
| Git | any recent 2.x | `git --version` | https://git-scm.com |
| Docker Desktop (only for the Docker path) | Compose 2.24 or newer | `docker compose version` | https://www.docker.com/products/docker-desktop |

Nothing else: no database server, no Python, no Visual Studio. The database is a SQLite file the migrations create. `better-sqlite3` and `sharp` ship prebuilt binaries for Windows, macOS and Linux (x64/arm64).

### Path A: Node.js (recommended for the exam)
Windows PowerShell (Git Bash / macOS: `cp` instead of `Copy-Item`):
```sh
git clone <repo-url> moodul4          # or unzip the folder
cd moodul4
npm ci                                 # installs the exact versions from package-lock.json
Copy-Item .env.example .env            # Git Bash / macOS: cp .env.example .env
# open .env and set:
#   SESSION_SECRET  a long random string: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
#   ADMIN_EMAIL     the admin's e-mail
#   ADMIN_PASSWORD  the admin's password (stored only as a bcrypt hash)
npm run migrate                        # creates data/deepcurrent.db and all tables
npm run seed                           # 6 expeditions, the admin from .env, copies the seed images
npm test                               # optional: 90+ checks on a throwaway database, all must pass
npm start                              # http://localhost:3000  (admin: http://localhost:3000/admin)
```
Seed images: `npm run seed` copies the 800 + 1600 px WebPs from `../moodul2/optimized` (the module 2 folder next to this one). If it is elsewhere, set `ASSETS_SRC=<folder>` in `.env` and run `npm run assets`.

If `npm ci` stops with a `node-gyp` / Visual Studio error, your npm is older than 11: run `npm ci --ignore-scripts` instead (the prebuilt binaries don't need the install scripts).

Without a `SESSION_SECRET` the server refuses to start and says which line of `.env` is missing.

### Path B: Docker (alternative)
Needs Docker Desktop running. **Not yet tested on a real Docker install:** the Dockerfile has not been built on this PC (Docker Desktop was not started); `docker compose config` validates the compose file.
```sh
cd moodul4
Copy-Item .env.example .env            # fill in SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
docker compose up --build              # http://localhost:3000
```
- The first start runs the migrations and the seed; later starts only run new migrations, so the admin's changes stay.
- The database and uploaded images live in the named volumes `db-data` and `uploads`. `docker compose down` keeps them, `docker compose down -v` deletes them.
- The seed images are mounted read-only from `../moodul2/optimized`; remove that line in `docker-compose.yml` if the folder isn't there (the site still runs, the seed expeditions just have no pictures).
- The container runs as the non-root `node` user and has a health check (`/healthz`).

### Database dump
`docs/dump.sql` is the full schema + the seed data (admin `admin@example.com` / `change-me-too`, change it after loading). Load it with `sqlite3 deepcurrent.db < docs/dump.sql`. Make it again after a schema or seed change: `npm run dump` (a test fails if a migration is missing from it).

## Scripts
| Command | Does |
|---|---|
| `npm start` | Starts the server (`src/server.js`) |
| `npm run migrate` | Runs new `migrations/NNN_*.sql` files in order, each in a transaction |
| `npm run seed` | Loads `seed/expeditions.json`, creates/updates the admin and copies the seed images; safe to run again (uploaded images are kept) |
| `npm run assets` | Copies only the seed images: the 800 + 1600 px WebPs from `../moodul2/optimized` (or `ASSETS_SRC` in `.env`) into `public/images/expeditions/` |
| `npm test` | Integration tests (`node --test`, files in `test/`). Every test starts its own app on a throwaway database and uploads folder, so one failure never stops the others. Covers login, CSRF, guard, rate limit, password hashing, SQL parameters, create/edit/delete, uploads, sessions surviving a restart, the missing-secret refusal, the health check and the dump. `npm run smoke` is the same |
| `npm run dump` | Writes `docs/dump.sql` from a fresh migrate + seed |

GitHub Actions (`.github/workflows/test.yml`) runs `npm ci --ignore-scripts` and `npm test` on every push and pull request (Node 24.12.0, Ubuntu 24.04). Not run on GitHub yet: there is no remote (`GIT-LINK.txt`).

## Folders
- `migrations/` numbered SQL files (database structure)
- `scripts/` migrate, seed, assets, dump and the Docker start script
- `test/` integration tests (`helpers.js` = throwaway DB, app, cookie client)
- `seed/` expedition data (from the content plan) and image alt texts (draft, not yet approved)
- `src/` app: `app.js` (app factory), `server.js`, `routes/` (`admin.js`, `admin-expeditions.js`, `admin-images.js`), `middleware/` (session, CSRF, admin guard), `lib/` (`slug.js`, `images.js`), `validation.js`, `helpers.js` (Handlebars: numbers as "4 850 m", "4 900 €")
- `public/` admin CSS; `public/images/expeditions/` seed images (copied, git-ignored)
- `uploads/expeditions/` images uploaded in the admin (git-ignored, created on first upload)
- `views/` Handlebars layouts and views
- `docs/` stack choice (`valik.md`) and the database dump (`dump.sql`)
- `Dockerfile`, `docker-compose.yml`, `.dockerignore`: the Docker path

## Admin guide: expeditions and images
Log in at `/admin`. The dashboard lists every expedition with **Muuda** (edit) and **Kustuta** (delete) links.

**Add.** Click **+ Lisa ekspeditsioon**, fill in the form and press **Salvesta ekspeditsioon**. Every field is checked on the server: a wrong field gets a red message under it and what you typed stays in the form. Rules worth knowing:
- Duration counts the first and last day: 8 to 21 June = 14 days. The form says the right number if it doesn't match.
- Free seats can't be more than total seats; depth is 0 to 11 000 m.
- The web address (slug) is made from the name once, when the expedition is created: "Öine süvamere šõu" becomes `oine-suvamere-sou`. If it is taken, `-2` is added. Editing the name later does not change the address, so shared links keep working.
- **Avaldatud** (published) unticked = hidden from the public pages but kept in the database.

**Images.** After saving you land on the edit page. Under **Pildid**:
- **Lisa pilte**: choose up to 3 files at once (JPEG, PNG or WebP, max 8 MB, at least 400 px wide) and write a description (alt text, 10-250 characters) for each. The server checks the file's real type from its bytes (a renamed text file is refused), then makes WebP copies at 800 and 1600 px wide into `uploads/expeditions/`. A smaller picture is never enlarged: a 600 px image gets one 600 px copy. If one file in the batch is wrong, nothing is saved and the descriptions you typed stay.
- **↑ / ↓** move an image; the first image is the one on the cards.
- **Salvesta kirjeldus** saves a changed alt text; **Eemalda** removes the image (an uploaded image's files are deleted too; seed images are shared, so their files stay).

**Edit.** **Muuda** opens the same form with the saved values; **Salvesta muudatused** saves.

**Delete.** **Kustuta** opens a confirm page first (nothing is deleted by the link). **Jah, kustuta** deletes the expedition, its image rows and its uploaded files. An expedition that has registrations can't be deleted: the page says how many and suggests unticking **Avaldatud** instead.

## Security (exam rules)
| Rule | Where |
|---|---|
| Passwords hashed (bcrypt, 12 rounds) | `scripts/seed.js`, `src/routes/admin.js` |
| Parameterised queries only | every `db.prepare(...)` uses `?` or `@name` |
| Server-side validation | `src/validation.js` (zod): login, expedition (create + edit share one schema), alt text |
| Safe uploads | `src/routes/admin-images.js` + `src/lib/images.js`: multer memory storage, 8 MB / 3 files limit, type from magic bytes, sharp re-encodes to WebP (drops EXIF/GPS), random file names, pixel limit |
| CSRF on state-changing forms | `src/middleware/csrf.js` (csrf-sync), applied to every POST in `src/app.js`; the image upload form (multipart) is checked in its route right after multer reads the body |
| Secrets in `.env` | `src/config.js`; `.env` is in `.gitignore` and `.dockerignore`; without `SESSION_SECRET` the server refuses to start (`test/config.test.js`) |

Also: httpOnly + SameSite=Lax session cookie, sessions stored in SQLite (`src/lib/session-store.js`, expired ones pruned every 15 min), new session id on login, 5 failed logins per IP per 15 min, security headers (helmet).

## Status
- M4-1: database, seed, admin login/logout, dashboard.
- M4-2: expedition create/edit/delete, image upload/reorder/remove, number format, smoke checks for all of it.
- M4-4: `node --test` integration tests, sessions in SQLite (a restart keeps the admin logged in), Dockerfile + compose (build not yet run), GitHub Actions workflow (not run on GitHub yet), install guide, `docs/dump.sql`.
- Next: public pages from module 3, contact and registration forms.
