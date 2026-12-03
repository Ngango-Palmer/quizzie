'use strict';
const crypto = require('node:crypto');
const express = require('express');
const { HttpError } = require('./errors');

const DIFFICULTIES = ['easy', 'medium', 'hard', 'any'];
const SECONDS_PER_QUESTION = 30;
const GRACE_SECONDS = 5; // allowance for network delay on submit

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid quiz id.');
  return id;
}

function quizRouter({ db, now }) {
  const router = express.Router();

  // GET /api/categories -> available categories with question counts per difficulty
  router.get('/categories', (req, res) => {
    const rows = db.prepare(`
      SELECT category, difficulty, COUNT(*) AS n
      FROM questions GROUP BY category, difficulty ORDER BY category`).all();
    const byCat = new Map();
    for (const r of rows) {
      if (!byCat.has(r.category)) byCat.set(r.category, { name: r.category, easy: 0, medium: 0, hard: 0, total: 0 });
      const c = byCat.get(r.category);
      c[r.difficulty] = r.n;
      c.total += r.n;
    }
    res.json({ categories: [...byCat.values()] });
  });

  // POST /api/quizzes -> start a quiz. Response contains the questions WITHOUT answers.
  router.post('/quizzes', (req, res) => {
    const { category, difficulty = 'any', count } = req.body ?? {};
    if (typeof category !== 'string' || category.trim() === '') {
      throw new HttpError(400, 'Choose a category.');
    }
    if (!DIFFICULTIES.includes(difficulty)) {
      throw new HttpError(400, 'Difficulty must be easy, medium, hard or any.');
    }
    if (!Number.isInteger(count) || count < 5 || count > 20) {
      throw new HttpError(400, 'Number of questions must be a whole number from 5 to 20.');
    }

    const pool = difficulty === 'any'
      ? db.prepare('SELECT id FROM questions WHERE category = ?').all(category)
      : db.prepare('SELECT id FROM questions WHERE category = ? AND difficulty = ?').all(category, difficulty);
    if (pool.length < count) {
      throw new HttpError(400, `Only ${pool.length} questions are available for that choice. Pick fewer questions or another difficulty.`);
    }

    const ids = shuffle(pool.map((r) => r.id)).slice(0, count);
    const timeLimit = count * SECONDS_PER_QUESTION;
    const startedAt = now();
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO quiz_sessions (user_id, category, difficulty, question_ids, started_at, time_limit_sec, total)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(req.user.id, category, difficulty, JSON.stringify(ids), startedAt, timeLimit, count);

    const getQ = db.prepare('SELECT id, type, question, correct_answer, incorrect_answers FROM questions WHERE id = ?');
    const questions = ids.map((id) => {
      const q = getQ.get(id);
      const choices = q.type === 'boolean'
        ? ['True', 'False']
        : shuffle([q.correct_answer, ...JSON.parse(q.incorrect_answers)]);
      return { id: q.id, type: q.type, question: q.question, choices }; // no correct answer here
    });

    res.status(201).json({
      quizId: Number(lastInsertRowid),
      category,
      difficulty,
      timeLimitSec: timeLimit,
      startedAt: new Date(startedAt).toISOString(),
      questions,
    });
  });

  // POST /api/quizzes/:id/submit -> validate, score, save, return per-question feedback
  router.post('/quizzes/:id/submit', (req, res) => {
    const id = parseId(req.params.id);
    const { answers } = req.body ?? {};
    if (!Array.isArray(answers)) throw new HttpError(400, 'answers must be an array.');

    const session = db.prepare('SELECT * FROM quiz_sessions WHERE id = ?').get(id);
    if (!session) throw new HttpError(404, 'Quiz not found.');
    if (session.user_id !== req.user.id) throw new HttpError(403, 'This quiz belongs to another user.');
    if (session.submitted_at !== null) throw new HttpError(409, 'This quiz has already been submitted.');

    const elapsedSec = (now() - session.started_at) / 1000;
    if (elapsedSec > session.time_limit_sec + GRACE_SECONDS) {
      throw new HttpError(409, 'Time is up: this quiz can no longer be submitted.');
    }

    const questionIds = JSON.parse(session.question_ids);
    const given = new Map();
    for (const a of answers) {
      if (!a || !Number.isInteger(a.questionId) || !questionIds.includes(a.questionId)) {
        throw new HttpError(400, 'Each answer must reference a question from this quiz.');
      }
      if (a.answer !== null && a.answer !== undefined && typeof a.answer !== 'string') {
        throw new HttpError(400, 'Each answer must be text or null.');
      }
      given.set(a.questionId, a.answer ?? null);
    }

    const getQ = db.prepare('SELECT id, question, correct_answer, explanation FROM questions WHERE id = ?');
    const feedback = questionIds.map((qid) => {
      const q = getQ.get(qid);
      const answer = given.has(qid) ? given.get(qid) : null;
      const correct = answer !== null && answer === q.correct_answer;
      return {
        questionId: qid,
        question: q.question,
        yourAnswer: answer,
        correctAnswer: q.correct_answer,
        correct,
        explanation: q.explanation,
      };
    });
    const score = feedback.filter((f) => f.correct).length;

    const save = db.transaction(() => {
      // Guard against a race where two submits arrive at once: only one UPDATE can succeed.
      const upd = db.prepare(`
        UPDATE quiz_sessions SET submitted_at = ?, score = ?
        WHERE id = ? AND submitted_at IS NULL`).run(now(), score, id);
      if (upd.changes === 0) throw new HttpError(409, 'This quiz has already been submitted.');
      const ins = db.prepare('INSERT INTO session_answers (session_id, question_id, answer, is_correct) VALUES (?, ?, ?, ?)');
      for (const f of feedback) ins.run(id, f.questionId, f.yourAnswer, f.correct ? 1 : 0);
    });
    save();

    res.json({
      quizId: id,
      score,
      total: session.total,
      percent: Math.round((score / session.total) * 100),
      elapsedSec: Math.round(elapsedSec),
      feedback,
    });
  });

  return router;
}

module.exports = { quizRouter, SECONDS_PER_QUESTION, GRACE_SECONDS };
