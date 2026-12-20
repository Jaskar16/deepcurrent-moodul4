// Starts the HTTP server. Run with: npm start
import { config } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';

// Read the secret first: without it the app refuses to start (before touching the database).
const sessionSecret = config.sessionSecret();
const db = openDb();
const app = createApp({ db, sessionSecret });

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`DeepCurrent back-end: http://localhost:${config.port}`);
});

function shutdown() {
  server.close(() => {
    app.locals.sessionStore.close();
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
