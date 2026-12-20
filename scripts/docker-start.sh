#!/bin/sh
# Container start (Dockerfile CMD): migrate, seed once, copy the seed images, then run the server.
# The seed runs only on the first start (marker file in the data volume), so a restart
# never overwrites what the admin changed.
set -e
node scripts/migrate.js
if [ ! -f data/.seeded ]; then
  node scripts/seed.js
  touch data/.seeded
fi
# Seed images come from the read-only /assets mount (ASSETS_SRC); missing files are only a warning.
node scripts/assets.js || echo "Seed images missing: mount moodul2/optimized at /assets (see docker-compose.yml)."
exec node src/server.js
