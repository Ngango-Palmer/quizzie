'use strict';
const path = require('node:path');
const Anthropic = require('@anthropic-ai/sdk');
const { openDatabase } = require('./db');
const { createApp } = require('./app');

// Load .env if present. Secrets (ANTHROPIC_API_KEY) come from the environment, never from code.
try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* no .env file */ }

const PORT = Number(process.env.PORT) || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'quizzie.db');
const isProd = process.env.NODE_ENV === 'production';
// Secure cookies need HTTPS. On EC2 we terminate HTTPS in Caddy, so this defaults to on in production.
const secureCookies = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd;

const db = openDatabase(DB_FILE);
const { n } = db.prepare('SELECT COUNT(*) AS n FROM questions').get();
if (n === 0) console.warn('No questions in the database yet. Run "npm run seed:offline" first.');

const SDK = Anthropic.default || Anthropic;
const aiClient = process.env.ANTHROPIC_API_KEY ? new SDK() : null; // reads ANTHROPIC_API_KEY itself
if (!aiClient) console.warn('ANTHROPIC_API_KEY is not set: the coach runs with the scripted stand-in brain.');

const app = createApp({ db, secureCookies, aiClient, trustProxy: process.env.TRUST_PROXY === 'true' });
app.listen(PORT, () => {
  console.log(`Quizzie running on port ${PORT} (${n} questions, coach: ${aiClient ? 'Claude' : 'scripted'})`);
});
