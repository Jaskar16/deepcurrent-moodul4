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
                            # + copies the seed images from ../moodul2/optimized (see below)
npm start                   # http://localhost:3000
```
Admin: http://localhost:3000/admin (log in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env`).

## Scripts
| Command | Does |
|---|---|
| `npm start` | Starts the server (`src/server.js`) |
| `npm run migrate` | Runs new `migrations/NNN_*.sql` files in order, each in a transaction |
| `npm run seed` | Loads `seed/expeditions.json`, creates/updates the admin and copies the seed images; safe to run again (uploaded images are kept) |
| `npm run assets` | Copies only the seed images: the 800 + 1600 px WebPs from `../moodul2/optimized` (or `ASSETS_SRC` in `.env`) into `public/images/expeditions/` |
| `npm run smoke` | Three check scripts, each on its own throwaway database: `smoke.js` (login, CSRF 403, guard, rate limit), `smoke-crud.js` (create/edit/delete), `smoke-images.js` (upload, file checks, reorder, remove). Prints PASS/FAIL per check, exit 1 on any failure |

## Folders
- `migrations/` numbered SQL files (database structure)
- `scripts/` migrate, seed, assets and smoke scripts (`scripts/lib/harness.js` = shared test helpers)
- `seed/` expedition data (from the content plan) and image alt texts (draft, not yet approved)
- `src/` app: `app.js` (app factory), `server.js`, `routes/` (`admin.js`, `admin-expeditions.js`, `admin-images.js`), `middleware/` (session, CSRF, admin guard), `lib/` (`slug.js`, `images.js`), `validation.js`, `helpers.js` (Handlebars: numbers as "4 850 m", "4 900 €")
- `public/` admin CSS; `public/images/expeditions/` seed images (copied, git-ignored)
- `uploads/expeditions/` images uploaded in the admin (git-ignored, created on first upload)
- `views/` Handlebars layouts and views
- `docs/` stack choice and, later, the guides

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
| Secrets in `.env` | `src/config.js`; `.env` is in `.gitignore` |

Also: httpOnly + SameSite=Lax session cookie, new session id on login, 5 failed logins per IP per 15 min, security headers (helmet).

## Status
- M4-1: database, seed, admin login/logout, dashboard.
- M4-2: expedition create/edit/delete, image upload/reorder/remove, number format, smoke checks for all of it.
- Next: public pages from module 3, contact and registration forms.
