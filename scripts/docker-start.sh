#!/bin/sh
# Container start (Dockerfile CMD): migrate, seed once, copy the seed images, then run the server.
# The seed runs only on the first start (marker file in the data volume), so a seed expedition the admin
# deleted doesn't come back with every restart. On a restored database it only adds what is missing.
set -e
node scripts/migrate.js
if [ ! -f data/.seeded ]; then
  node scripts/seed.js
  touch data/.seeded
fi
# Seed images come from the read-only /assets mount (ASSETS_SRC); missing files are only a warning.
# --no-site: module 3's build is not in the image; its files are already in public/.
node scripts/assets.js --no-site || echo "Seed images missing: mount moodul2/optimized at /assets (see docker-compose.yml)."
exec node src/server.js
