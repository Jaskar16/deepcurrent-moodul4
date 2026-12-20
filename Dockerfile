# syntax=docker/dockerfile:1
# DeepCurrent back-end. Build: docker compose build   Run: docker compose up
# Node pinned by exact tag (Debian bookworm slim, glibc): better-sqlite3 and sharp use their
# prebuilt linux-x64/arm64 binaries, so no compiler is needed.

# --- Stage 1: production dependencies only ---
FROM node:24.12.0-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: better-sqlite3 ships prebuilt binaries (prebuilds/), sharp installs its
# @img/sharp-linux-* package; nothing needs an install script or node-gyp.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# --- Stage 2: runtime ---
FROM node:24.12.0-bookworm-slim AS runtime
WORKDIR /app
ENV PORT=3000 \
    DB_FILE=/app/data/deepcurrent.db \
    UPLOADS_DIR=/app/uploads \
    ASSETS_SRC=/assets
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
COPY seed ./seed
COPY views ./views
COPY public ./public
# Writable folders for the non-root "node" user (data and uploads become named volumes).
RUN mkdir -p data uploads public/images/expeditions \
 && chown -R node:node data uploads public/images/expeditions
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "scripts/docker-start.sh"]
