'use strict';
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const { createRepositories } = require('./repositories');
const { createQuizService } = require('./services/quizService');
const { createCoach } = require('./ai/coach');
const { authRouter, requireAuth } = require('./auth');
const { quizRouter } = require('./quizzes');
const { resultsRouter } = require('./results');
const { coachRouter, evaluationRouter } = require('./coachRoutes');
const { errorHandler } = require('./errors');

/**
 * Build the Express app. Dependencies are injected so tests can pass an in-memory database,
 * a fake clock (for the time-limit test) and a fake AI client (no API calls in tests).
 *
 *   db             better-sqlite3 database
 *   now            clock function, returns epoch ms
 *   secureCookies  mark the session cookie Secure (true behind HTTPS)
 *   aiClient       Anthropic SDK client; when omitted, the coach route returns 503
 */
function createApp({ db, now = Date.now, secureCookies = false, aiClient = null, trustProxy = false } = {}) {
  const repos = createRepositories(db);
  const quizService = createQuizService({ repos, now });
  const coach = aiClient ? createCoach({ client: aiClient, repos, quizService, now }) : null;

  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', 1); // behind Caddy/nginx on EC2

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
    res.json({ status: 'ok', questions: repos.questions.count(), coach: coach ? 'enabled' : 'disabled' });
  });

  app.use('/api/auth', authRouter({ repos, now, secureCookies }));
  app.use('/api', evaluationRouter({ repos })); // public: metrics page

  // Everything below requires a logged-in user.
  const auth = requireAuth({ repos, now });
  app.use('/api', auth, quizRouter({ repos, quizService }));
  app.use('/api', auth, resultsRouter({ repos }));
  app.use('/api', auth, coachRouter({ coach }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
