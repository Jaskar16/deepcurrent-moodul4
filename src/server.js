// Starts the HTTP server. Run with: npm start
import { config } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';

const db = openDb();
const app = createApp({ db, sessionSecret: config.sessionSecret() });

const server = app.listen(config.port, (error) => {
  if (error) throw error;
  console.log(`DeepCurrent back-end: http://localhost:${config.port}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
