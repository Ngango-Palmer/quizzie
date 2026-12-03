'use strict';
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { authRouter, requireAuth } = require('./auth');
const { quizRouter } = require('./quizzes');
const { resultsRouter } = require('./results');
const { errorHandler } = require('./errors');

/**
 * Build the Express app. Dependencies are injected so tests can pass an in-memory
 * database and a fake clock (for the time-limit test).
 */
function createApp({ db, now = Date.now, secureCookies = false } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // Basic security headers (no external CDNs are used, so a strict CSP works).
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    next();
  });

  app.use(express.json({ limit: '50kb' }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM questions').get();
    res.json({ status: 'ok', questions: n });
  });

  app.use('/api/auth', authRouter({ db, now, secureCookies }));

  // Everything below requires a logged-in user.
  const auth = requireAuth({ db, now });
  app.use('/api', auth, quizRouter({ db, now }));
  app.use('/api', auth, resultsRouter({ db }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
