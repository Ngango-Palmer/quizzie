'use strict';
const path = require('node:path');
const { openDatabase } = require('./db');
const { createApp } = require('./app');

// Load .env if present (Node 20.12+ / 21.7+).
try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* no .env file */ }

const PORT = Number(process.env.PORT) || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'quizzie.db');

const db = openDatabase(DB_FILE);
const { n } = db.prepare('SELECT COUNT(*) AS n FROM questions').get();
if (n === 0) console.warn('No questions in the database yet. Run "npm run seed" first.');

const app = createApp({ db, secureCookies: process.env.NODE_ENV === 'production' });
app.listen(PORT, () => {
  console.log(`Quizzie running at http://localhost:${PORT} (${n} questions loaded)`);
});
