// A small express-session store on the app's own SQLite database (table `sessions`, migration 008).
// Sessions survive a restart, and expired rows are deleted on start and every 15 minutes.
// Required store methods per the express-session README: get, set, destroy; plus touch, clear, length.
import session from 'express-session';

const DEFAULT_TTL = 2 * 60 * 60 * 1000; // used only if a session has no cookie expiry
const PRUNE_EVERY = 15 * 60 * 1000;

export class SqliteSessionStore extends session.Store {
  constructor(db, { pruneEvery = PRUNE_EVERY } = {}) {
    super();
    this.q = {
      get: db.prepare('SELECT sess FROM sessions WHERE sid = ? AND expires_at > ?'),
      set: db.prepare(`INSERT INTO sessions (sid, sess, expires_at) VALUES (?, ?, ?)
                       ON CONFLICT (sid) DO UPDATE SET sess = excluded.sess, expires_at = excluded.expires_at`),
      touch: db.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?'),
      destroy: db.prepare('DELETE FROM sessions WHERE sid = ?'),
      clear: db.prepare('DELETE FROM sessions'),
      length: db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?'),
      prune: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    };
    this.prune();
    this.timer = pruneEvery ? setInterval(() => this.prune(), pruneEvery) : null;
    this.timer?.unref(); // never keeps the process alive on its own
  }

  static expiry(sess) {
    const expires = sess?.cookie?.expires;
    return expires ? new Date(expires).getTime() : Date.now() + DEFAULT_TTL;
  }

  // Runs a synchronous query and reports to the callback the way express-session expects.
  static run(cb, fn) {
    let result;
    try {
      result = fn();
    } catch (err) {
      return cb?.(err);
    }
    cb?.(null, result);
  }

  get(sid, cb) {
    SqliteSessionStore.run(cb, () => {
      const row = this.q.get.get(sid, Date.now());
      return row ? JSON.parse(row.sess) : null;
    });
  }

  set(sid, sess, cb) {
    SqliteSessionStore.run(cb, () => void this.q.set.run(sid, JSON.stringify(sess), SqliteSessionStore.expiry(sess)));
  }

  touch(sid, sess, cb) {
    SqliteSessionStore.run(cb, () => void this.q.touch.run(SqliteSessionStore.expiry(sess), sid));
  }

  destroy(sid, cb) {
    SqliteSessionStore.run(cb, () => void this.q.destroy.run(sid));
  }

  clear(cb) {
    SqliteSessionStore.run(cb, () => void this.q.clear.run());
  }

  length(cb) {
    SqliteSessionStore.run(cb, () => this.q.length.get(Date.now()).n);
  }

  prune() {
    return this.q.prune.run(Date.now()).changes;
  }

  close() {
    if (this.timer) clearInterval(this.timer);
  }
}
