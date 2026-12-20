-- Admin login sessions (express-session store), so a restart keeps admins logged in.
-- expires_at is milliseconds since 1970 (from the session cookie); expired rows are pruned.
CREATE TABLE sessions (
  sid        TEXT PRIMARY KEY,
  sess       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_expires_at ON sessions (expires_at);
