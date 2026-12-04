'use strict';
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const { HttpError } = require('./errors');

const EVAL_FILE = path.join(__dirname, '..', 'data', 'eval', 'coach-results.json');
const SDK = Anthropic.default || Anthropic;

function mapAiError(err) {
  if (err instanceof HttpError) return err;
  if (err instanceof SDK.RateLimitError) return new HttpError(429, 'The AI coach is busy. Try again in a minute.');
  if (err instanceof SDK.AuthenticationError) return new HttpError(502, 'The AI service rejected our credentials.');
  if (err instanceof SDK.APIError) return new HttpError(502, 'The AI service is unavailable right now.');
  return err;
}

/** Coach routes (require login). */
function coachRouter({ coach }) {
  const router = express.Router();

  // POST /api/coach { message, history? } -> agent answer, tools used, and any action waiting for approval
  router.post('/coach', async (req, res) => {
    const { message, history } = req.body ?? {};
    try {
      res.json(await coach.ask(req.user.id, message, history));
    } catch (err) {
      throw mapAiError(err);
    }
  });

  // POST /api/coach/approve { name, args } -> the human-in-the-loop step for side-effect tools (start_quiz)
  router.post('/coach/approve', (req, res) => {
    const { name, args } = req.body ?? {};
    res.status(201).json(coach.approve(req.user.id, name, args));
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
