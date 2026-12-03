'use strict';
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const { HttpError } = require('./errors');

const EVAL_FILE = path.join(__dirname, '..', 'data', 'eval', 'coach-results.json');
const SDK = Anthropic.default || Anthropic;

/** POST /api/coach -> the AI study coach (requires login). */
function coachRouter({ coach }) {
  const router = express.Router();
  router.post('/coach', async (req, res) => {
    if (!coach) throw new HttpError(503, 'The AI coach is not configured on this server (missing ANTHROPIC_API_KEY).');
    const { message, history } = req.body ?? {};
    try {
      res.json(await coach.ask(req.user.id, message, history));
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (err instanceof SDK.RateLimitError) throw new HttpError(429, 'The AI coach is busy. Try again in a minute.');
      if (err instanceof SDK.AuthenticationError) throw new HttpError(502, 'The AI service rejected our credentials.');
      if (err instanceof SDK.APIError) throw new HttpError(502, 'The AI service is unavailable right now.');
      throw err;
    }
  });
  return router;
}

/** GET /api/evaluation -> latest offline evaluation results + live latency from the server log (public). */
function evaluationRouter({ repos }) {
  const router = express.Router();
  router.get('/evaluation', (req, res) => {
    let offline = null;
    try { offline = JSON.parse(fs.readFileSync(EVAL_FILE, 'utf8')); } catch { /* not run yet */ }
    const live = repos.coachLogs.summary();
    res.json({
      offline,
      live: {
        requests: live.requests,
        avgLatencyMs: live.avg_latency_ms === null ? null : Math.round(live.avg_latency_ms),
        failures: live.failures ?? 0,
      },
    });
  });
  return router;
}

module.exports = { coachRouter, evaluationRouter };
