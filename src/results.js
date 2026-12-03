'use strict';
const express = require('express');

function resultsRouter({ repos }) {
  const router = express.Router();

  // GET /api/results -> the current user's submitted quizzes, newest first
  router.get('/results', (req, res) => {
    res.json({
      results: repos.quizzes.listResults(req.user.id).map((r) => ({
        quizId: r.id,
        category: r.category,
        difficulty: r.difficulty,
        score: r.score,
        total: r.total,
        percent: Math.round((r.score / r.total) * 100),
        submittedAt: new Date(r.submitted_at).toISOString(),
        durationSec: Math.round((r.submitted_at - r.started_at) / 1000),
      })),
    });
  });

  // GET /api/stats -> overall and per-category averages for the current user
  router.get('/stats', (req, res) => {
    res.json(repos.quizzes.stats(req.user.id));
  });

  return router;
}

module.exports = { resultsRouter };
