-- Session ids that were logged out (destroyed). A late save for such an id (a request that was still
-- running when the admin logged out) must not bring the session back, so set() skips these ids.
-- Kept for the session max age (2 h, expires_at in ms since 1970) and pruned with the sessions.
CREATE TABLE revoked_sessions (
  sid        TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_revoked_sessions_expires_at ON revoked_sessions (expires_at);
