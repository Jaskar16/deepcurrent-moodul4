-- DeepCurrent database dump (SQLite): schema + seed data.
-- Made by `npm run dump` (scripts/dump.js) from a fresh migrate + seed. Load: sqlite3 new.db < docs/dump.sql
-- Admin: admin@example.com / change-me-too (bcrypt hash below). Change it after loading.
PRAGMA foreign_keys = OFF;
BEGIN TRANSACTION;

CREATE TABLE schema_migrations (
    name TEXT PRIMARY KEY,
    run_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('001_create_expeditions.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('002_create_expedition_images.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('003_create_admins.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('004_create_contact_messages.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('005_create_registrations.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('006_create_donations.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('007_add_image_variants.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('008_create_sessions.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('009_add_registration_total.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('010_donation_amount_cents.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('011_create_revoked_sessions.sql', '2026-12-24 04:31:54');
INSERT INTO "schema_migrations" ("name", "run_at") VALUES ('012_approved_texts.sql', '2026-12-24 04:31:54');

CREATE TABLE expeditions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  name              TEXT    NOT NULL,
  slug              TEXT    NOT NULL UNIQUE,
  category          TEXT    NOT NULL,
  short_description TEXT    NOT NULL,
  description       TEXT    NOT NULL,
  location          TEXT    NOT NULL,
  region            TEXT    NOT NULL,          -- ocean, e.g. "Atlandi ookean"
  coordinates       TEXT,
  depth_m           INTEGER NOT NULL CHECK (depth_m BETWEEN 0 AND 11000),
  duration_days     INTEGER NOT NULL CHECK (duration_days > 0),
  price_eur         INTEGER NOT NULL CHECK (price_eur >= 0),
  start_date        TEXT    NOT NULL,          -- ISO date YYYY-MM-DD
  end_date          TEXT    NOT NULL CHECK (end_date >= start_date),
  seats_total       INTEGER NOT NULL DEFAULT 0 CHECK (seats_total >= 0),
  seats_free        INTEGER NOT NULL DEFAULT 0 CHECK (seats_free >= 0 AND seats_free <= seats_total),
  difficulty        TEXT,
  featured          INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  popular           INTEGER NOT NULL DEFAULT 0 CHECK (popular IN (0, 1)),
  published         INTEGER NOT NULL DEFAULT 1 CHECK (published IN (0, 1)),
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO "expeditions" ("id", "name", "slug", "category", "short_description", "description", "location", "region", "coordinates", "depth_m", "duration_days", "price_eur", "start_date", "end_date", "seats_total", "seats_free", "difficulty", "featured", "popular", "published", "created_at", "updated_at") VALUES (1, 'Mustad suitsetajad Kesk-Atlandi seljakul', 'mustad-suitsetajad', 'Hüdrotermaalallikad', 'Kaks nädalat Kesk-Atlandi seljakul, kus 2 300 meetri sügavusel voolab ookeanipõhjast kuuma mineraalirikast vett.', 'Rainbow'' hüdrotermaalväli asub Assooridest edelas, Kesk-Atlandi seljakul, umbes 2 300 meetri sügavusel. Seal tõuseb merepõhjast kuuma mineraalirikast vett, mis jahtudes ladestab kõrgeid korstnaid. Neid kutsutakse mustadeks suitsetajateks. Päikesevalgus nii sügavale ei ulatu, kuid elu on allikate ümber tihe: krevetid, karbid ja bakterikooslused saavad energiat vees lahustunud keemilistest ühenditest. Ekspeditsioonil juhib meeskond uurimislaevalt allveerobotit, kogub vee- ja kivimiproove ning filmib allikate ümbrust. Osalejana oled juhtimisruumis otsepildi juures, aitad laboris proove sorteerida ja märgistada ning pead vaatluspäevikut. Iga päev lõpeb lühikese kokkuvõttega, kus teadlased selgitavad, mida päeva jooksul nähti. Varasemat kogemust pole vaja, piisab uudishimust ja valmisolekust elada kaks nädalat laeva rütmis.', 'Rainbow'' hüdrotermaalväli, Kesk-Atlandi seljak', 'Atlandi ookean', '36°13,8′ N, 33°54,14′ W', 2300, 14, 6900, '2027-06-08', '2027-06-21', 12, 5, 'Keskmine', 1, 1, 1, '2026-12-24 04:31:54', '2026-12-24 04:31:54');
INSERT INTO "expeditions" ("id", "name", "slug", "category", "short_description", "description", "location", "region", "coordinates", "depth_m", "duration_days", "price_eur", "start_date", "end_date", "seats_total", "seats_free", "difficulty", "featured", "popular", "published", "created_at", "updated_at") VALUES (2, 'Kermadeci süviku põhjas', 'kermadeci-suvik', 'Süvikud', 'Süvamaandur laskub Kermadeci süvikus 9 800 meetri sügavusele ja toob tagasi pilte elust, mida vähesed on näinud.', 'Kermadeci süvik kulgeb Uus-Meremaast kirde poole ja on üks maailma sügavamaid süvikuid. Selle sügavaim koht, Scholl Deep, ulatub umbes 10 000 meetrini. Rõhk on seal ligikaudu tuhat korda suurem kui merepinnal. Süviku põhjas elavad siiski kirpvähilised, veidi kõrgemal ka kahvatud süvakalad. Ekspeditsioon kasutab süvamaandurit: kaamerate ja söödaga raami, mis lastakse laevalt põhja ja tõuseb mõne tunni või päeva pärast koos piltide ja proovidega tagasi pinnale. Kõige sügavam laskumine on kavandatud 9 800 meetrini. Osalejana aitad maandurit ette valmistada, jälgid selle tõusu ja vaatad esimeste seas läbi saabunud videod. Teekond süvikuni võtab mitu päeva ja töö käib iga ilmaga, seega on see programmi pikim ja kõige nõudlikum ekspeditsioon.', 'Kermadeci süvik (Scholl Deep), Uus-Meremaast kirdes', 'Vaikne ookean', '31°56′ S, 177°17′ W', 9800, 18, 8400, '2027-11-02', '2027-11-19', 10, 3, 'Nõudlik', 1, 1, 1, '2026-12-24 04:31:54', '2026-12-24 04:31:54');
INSERT INTO "expeditions" ("id", "name", "slug", "category", "short_description", "description", "location", "region", "coordinates", "depth_m", "duration_days", "price_eur", "start_date", "end_date", "seats_total", "seats_free", "difficulty", "featured", "popular", "published", "created_at", "updated_at") VALUES (3, 'Jää all Frami väinas', 'frami-vain', 'Polaarmeri', 'Gröönimaa ja Svalbardi vahel uurid süvamere elu, mis sõltub merejää alt põhja vajuvast toidust.', 'Frami väin Gröönimaa ja Svalbardi vahel on ainus sügav veetee Põhja-Jäämere ja Atlandi ookeani vahel. Siin kohtuvad soe Atlandi vesi ja polaarne merejää, mistõttu on väin hea koht jälgida, kuidas jää vähenemine süvamerd mõjutab. Meeskond laseb jääserval vette allveeroboti, filmib jääalust elu ja kogub põhjasetet kuni 2 500 meetri sügavuselt. Augustis on päike nii kaugel põhjas ööpäev läbi horisondi kohal ja tööd tehakse vahetustega. Osalejana pead jäävahti, aitad setteproove sõeluda ja paned kirja nähtud linnud ja mereimetajad. Ilm ja jää võivad plaane muuta, seega on päevakava paindlik. Polaartingimuste ohutuskoolitus on kohustuslik ja toimub enne laevale minekut.', 'Frami väin, Gröönimaa ja Svalbardi vahel', 'Põhja-Jäämeri', '79°00′ N, 4°20′ E', 2500, 16, 7600, '2027-08-05', '2027-08-20', 8, 2, 'Nõudlik', 1, 0, 1, '2026-12-24 04:31:54', '2026-12-24 04:31:54');
INSERT INTO "expeditions" ("id", "name", "slug", "category", "short_description", "description", "location", "region", "coordinates", "depth_m", "duration_days", "price_eur", "start_date", "end_date", "seats_total", "seats_free", "difficulty", "featured", "popular", "published", "created_at", "updated_at") VALUES (4, 'Hawaii sügavrifid', 'hawaii-sugavrifid', 'Sügavrifid', 'Kahekohalise allveesõidukiga laskud Hawaii sügavrifile, kuhu jõuab vaid nõrk sinine valgus.', 'Au''au kanal Maui ja Lāna''i saarte vahel on tuntud sügavrifide poolest. 30–130 meetri sügavusel kasvavad seal korallid ja vetikaväljad, mis katavad kohati peaaegu kogu põhja. Tavalisele sukeldujale jäävad need rifid liiga sügavale, kuid valgust on veel piisavalt, et korallid saaksid fotosünteesida. Selle ekspeditsiooni eripära on, et laskud ise: iga osaleja teeb koos piloodiga ühe laskumise akrüülkupliga kahekohalises allveesõidukis kuni 130 meetri sügavusele. Ülejäänud päevadel aitad laeval videotelt kalu loendada ja riffidest fotomosaiike kokku panna. Sukeldumistunnistust pole vaja, piisab heast tervisest. Reis on programmi lühim ja sobib hästi esimeseks ekspeditsiooniks.', 'Au''au kanal, Maui ja Lāna''i vahel, Hawaii', 'Vaikne ookean', '20°49′ N, 156°41′ W', 130, 9, 4900, '2027-04-12', '2027-04-20', 6, 4, 'Kerge', 0, 1, 1, '2026-12-24 04:31:54', '2026-12-24 04:31:54');
INSERT INTO "expeditions" ("id", "name", "slug", "category", "short_description", "description", "location", "region", "coordinates", "depth_m", "duration_days", "price_eur", "start_date", "end_date", "seats_total", "seats_free", "difficulty", "featured", "popular", "published", "created_at", "updated_at") VALUES (5, 'Great Meteori veealune mägi', 'great-meteor', 'Veealused mäed', 'Veealune mägi tõuseb ookeanipõhjast üle nelja kilomeetri ja selle tipp jääb vaid 270 meetri sügavusele.', 'Great Meteori veealune mägi asub Assooridest umbes 1 000 km lõunas. Selle lame tipp on umbes 270 meetri sügavusel, nõlvad aga laskuvad üle nelja kilomeetri sügavusele ookeanipõhja. Sellised mäed suunavad hoovusi, toovad toitaineid ülespoole ja on paljudele kaladele ning korallidele nagu saar keset avaookeani. Ekspeditsioon kaardistab mäe nõlva 270 ja 1 500 meetri vahel: allveerobot liigub mööda nõlva alla ja salvestab, kuidas elustik sügavusega muutub. Osalejana aitad videot kirjeldada, õpid laboris ära tundma sagedasemaid liigirühmi ja koostad koos teadlastega mäe sügavusprofiili. Laev on avaookeanil üle nädala, seega tasub merehaigusega arvestada.', 'Great Meteori veealune mägi, Assooridest umbes 1 000 km lõunas', 'Atlandi ookean', '29°57′ N, 28°35′ W', 1500, 12, 5800, '2027-09-14', '2027-09-25', 12, 7, 'Keskmine', 0, 0, 1, '2026-12-24 04:31:54', '2026-12-24 04:31:54');
INSERT INTO "expeditions" ("id", "name", "slug", "category", "short_description", "description", "location", "region", "coordinates", "depth_m", "duration_days", "price_eur", "start_date", "end_date", "seats_total", "seats_free", "difficulty", "featured", "popular", "published", "created_at", "updated_at") VALUES (6, 'Porcupine''i süvatasandik', 'porcupine-suvatasandik', 'Süvatasandikud', 'Peaaegu viie kilomeetri sügavusel laiuval tasandikul uurid, kuidas pinnalt alla vajuv merelumi süvamerd toidab.', 'Porcupine''i süvatasandik asub Iirimaast umbes 480 km edelas, Põhja-Atlandil. 4 850 meetri sügavusel on põhi lauge ja pehme, kuid see pole tühi. Sinna vajub pidevalt merelumi, pinnakihtidest pärit orgaaniliste osakeste sadu, ja sellest elavad meripurgid, käsnad ja põhjaussid. Teadlased on sellel alal ookeani muutusi jälginud juba üle kahekümne aasta. DeepCurrenti ekspeditsioon kasutab põhjakaameraid ja setteproovivõtjat, et mõõta, kui palju toitu põhja jõuab ja kes seda ära kasutavad. Osalejana aitad proove võtta, sõeluda ja pildistada ning kirjeldad põhjakaamera videoid. Reis on lühike ja rahulik ning sobib neile, kes tahavad süvamere tööd näha ilma pika merereisita.', 'Porcupine''i süvatasandik, Iirimaast umbes 480 km edelas', 'Atlandi ookean', '49°00′ N, 16°30′ W', 4850, 10, 4200, '2027-05-18', '2027-05-27', 14, 9, 'Kerge', 0, 1, 1, '2026-12-24 04:31:54', '2026-12-24 04:31:54');

CREATE TABLE expedition_images (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  expedition_id INTEGER NOT NULL REFERENCES expeditions (id) ON DELETE CASCADE,
  file          TEXT    NOT NULL,              -- file name stem, e.g. "02-exp-vents"
  alt           TEXT    NOT NULL DEFAULT '',
  sort          INTEGER NOT NULL DEFAULT 0
, source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed', 'upload')), widths TEXT NOT NULL DEFAULT '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (1, 1, '02-exp-vents', 'Allveerobot valgustab hüdrotermaalallika kõrgeid korstnaid, mille seinu katavad tihedad heledate krevettide parved.', 0, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (2, 1, '08-detail-vessel', 'Uurimislaev laseb koidikul ahtrikraanaga vette kollase allveesõiduki.', 1, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (3, 1, '09-detail-lab', 'Laeva labor öösel: klaaspurkides helendavad meduusid ja väikesed süvamere kalad, kõrval mikroskoop.', 2, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (4, 2, '03-exp-trench', 'Süvamaandur süviku põhjas, selle valgusvihus ujuvad läbipaistvad kirpvähilised ja kahvatu kala.', 0, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (5, 2, '08-detail-vessel', 'Uurimislaev laseb koidikul ahtrikraanaga vette kollase allveesõiduki.', 1, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (6, 2, '09-detail-lab', 'Laeva labor öösel: klaaspurkides helendavad meduusid ja väikesed süvamere kalad, kõrval mikroskoop.', 2, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (7, 3, '04-exp-ice', 'Vaade merejää alt: allveerobot tõuseb kaabli otsas jääaugu poole, jää pragudest paistab sinakasrohelist valgust ja vees helendavad kammloomad.', 0, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (8, 3, '08-detail-vessel', 'Uurimislaev laseb koidikul ahtrikraanaga vette kollase allveesõiduki.', 1, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (9, 3, '09-detail-lab', 'Laeva labor öösel: klaaspurkides helendavad meduusid ja väikesed süvamere kalad, kõrval mikroskoop.', 2, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (10, 4, '05-exp-twilight', 'Kahekohaline akrüülkupliga allveesõiduk sügaval rifil korallide ja hõbedaste kalaparvede keskel.', 0, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (11, 4, '08-detail-vessel', 'Uurimislaev laseb koidikul ahtrikraanaga vette kollase allveesõiduki.', 1, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (12, 4, '09-detail-lab', 'Laeva labor öösel: klaaspurkides helendavad meduusid ja väikesed süvamere kalad, kõrval mikroskoop.', 2, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (13, 5, '10-exp-seamount', 'Allveerobot valgustab veealuse mäe järsku nõlva, mida katavad oranžid ja valged sarvkorallid ning torujad klaaskäsnad; korallide vahel ujuvad väikesed punakad kalad.', 0, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (14, 5, '08-detail-vessel', 'Uurimislaev laseb koidikul ahtrikraanaga vette kollase allveesõiduki.', 1, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (15, 5, '09-detail-lab', 'Laeva labor öösel: klaaspurkides helendavad meduusid ja väikesed süvamere kalad, kõrval mikroskoop.', 2, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (16, 6, '11-exp-abyss', 'Süvatasandiku mudane põhi instrumendiraami prožektorite valguses: läbipaistvad meripurgid, käsnad, urgude avad ja langev merelumi.', 0, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (17, 6, '08-detail-vessel', 'Uurimislaev laseb koidikul ahtrikraanaga vette kollase allveesõiduki.', 1, 'seed', '800,1600');
INSERT INTO "expedition_images" ("id", "expedition_id", "file", "alt", "sort", "source", "widths") VALUES (18, 6, '09-detail-lab', 'Laeva labor öösel: klaaspurkides helendavad meduusid ja väikesed süvamere kalad, kõrval mikroskoop.', 2, 'seed', '800,1600');

CREATE TABLE admins (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,              -- bcrypt hash, never the password
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO "admins" ("id", "email", "password_hash", "created_at") VALUES (1, 'admin@example.com', '$2b$12$N.zUfTGsmUxWK737Pf/HAuVCpqItQiFrjBnTri1fRWI3h980Cvyda', '2026-12-24 04:31:54');

CREATE TABLE contact_messages (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL,
  topic         TEXT    NOT NULL,
  expedition_id INTEGER REFERENCES expeditions (id) ON DELETE SET NULL,
  message       TEXT    NOT NULL,
  consent       INTEGER NOT NULL CHECK (consent = 1),
  is_read       INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE registrations (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  expedition_id INTEGER NOT NULL REFERENCES expeditions (id) ON DELETE RESTRICT,
  participants  INTEGER NOT NULL CHECK (participants BETWEEN 1 AND 4),
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL,
  phone         TEXT,
  experience    TEXT    NOT NULL CHECK (experience IN ('algaja', 'moningane', 'kogenud')),
  notes         TEXT,
  adult         INTEGER NOT NULL CHECK (adult = 1),
  consent       INTEGER NOT NULL CHECK (consent = 1),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
, total_eur INTEGER NOT NULL DEFAULT 0 CHECK (total_eur >= 0));

CREATE TABLE sessions (
  sid        TEXT PRIMARY KEY,
  sess       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE "donations" (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  amount_cents  INTEGER NOT NULL CHECK (amount_cents BETWEEN 500 AND 1000000),
  frequency     TEXT    NOT NULL CHECK (frequency IN ('once', 'monthly')),
  name          TEXT,                            -- empty = anonymous
  email         TEXT    NOT NULL,
  message       TEXT,
  consent       INTEGER NOT NULL CHECK (consent = 1),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE revoked_sessions (
  sid        TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_expeditions_category ON expeditions (category);

CREATE INDEX idx_expeditions_start_date ON expeditions (start_date);

CREATE INDEX idx_expedition_images_expedition ON expedition_images (expedition_id, sort);

CREATE INDEX idx_registrations_expedition ON registrations (expedition_id);

CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);

CREATE INDEX idx_revoked_sessions_expires_at ON revoked_sessions (expires_at);

COMMIT;
PRAGMA foreign_keys = ON;
