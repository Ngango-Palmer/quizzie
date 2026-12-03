'use strict';
const express = require('express');
const { HttpError } = require('./errors');

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid quiz id.');
  return id;
}

/** REST routes for quizzes. Validation and scoring live in services/quizService.js. */
function quizRouter({ repos, quizService }) {
  const router = express.Router();

  // GET /api/categories -> categories with question counts per difficulty
  router.get('/categories', (req, res) => {
    res.json({ categories: repos.questions.categories() });
  });

  // POST /api/quizzes -> start a quiz (201). Questions come back WITHOUT answers.
  router.post('/quizzes', (req, res) => {
    res.status(201).json(quizService.startQuiz(req.user.id, req.body ?? {}));
  });

  // POST /api/quizzes/:id/submit -> owner, duplicate and time checks, then score + feedback
  router.post('/quizzes/:id/submit', (req, res) => {
    const id = parseId(req.params.id);
    res.json(quizService.submitQuiz(req.user.id, id, (req.body ?? {}).answers));
  });

  return router;
}

module.exports = { quizRouter };
