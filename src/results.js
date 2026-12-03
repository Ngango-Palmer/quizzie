'use strict';
const express = require('express');

function resultsRouter({ db }) {
  const router = express.Router();

  // GET /api/results -> the current user's submitted quizzes, newest first
  router.get('/results', (req, res) => {
    const rows = db.prepare(`
      SELECT id, category, difficulty, score, total, started_at, submitted_at
      FROM quiz_sessions
      WHERE user_id = ? AND submitted_at IS NOT NULL
      ORDER BY submitted_at DESC, id DESC`).all(req.user.id);
    res.json({
      results: rows.map((r) => ({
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
    const overall = db.prepare(`
      SELECT COUNT(*) AS attempts, SUM(score) AS correct, SUM(total) AS answered
      FROM quiz_sessions WHERE user_id = ? AND submitted_at IS NOT NULL`).get(req.user.id);
    const perCat = db.prepare(`
      SELECT category, COUNT(*) AS attempts,
             AVG(100.0 * score / total) AS avg_percent,
             MAX(100.0 * score / total) AS best_percent
      FROM quiz_sessions WHERE user_id = ? AND submitted_at IS NOT NULL
      GROUP BY category ORDER BY category`).all(req.user.id);
    res.json({
      attempts: overall.attempts,
      averagePercent: overall.answered ? Math.round((100 * overall.correct) / overall.answered) : null,
      categories: perCat.map((c) => ({
        category: c.category,
        attempts: c.attempts,
        averagePercent: Math.round(c.avg_percent),
        bestPercent: Math.round(c.best_percent),
      })),
    });
  });

  return router;
}

module.exports = { resultsRouter };
