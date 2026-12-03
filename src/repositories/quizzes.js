'use strict';

function quizRepository(db) {
  const insert = db.prepare(`
    INSERT INTO quiz_sessions (user_id, category, difficulty, question_ids, started_at, time_limit_sec, total)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const byId = db.prepare('SELECT * FROM quiz_sessions WHERE id = ?');
  const markSubmitted = db.prepare(`
    UPDATE quiz_sessions SET submitted_at = ?, score = ?
    WHERE id = ? AND submitted_at IS NULL`);
  const insertAnswer = db.prepare(
    'INSERT INTO session_answers (session_id, question_id, answer, is_correct) VALUES (?, ?, ?, ?)');
  const results = db.prepare(`
    SELECT id, category, difficulty, score, total, started_at, submitted_at
    FROM quiz_sessions
    WHERE user_id = ? AND submitted_at IS NOT NULL
    ORDER BY submitted_at DESC, id DESC`);
  const overall = db.prepare(`
    SELECT COUNT(*) AS attempts, SUM(score) AS correct, SUM(total) AS answered
    FROM quiz_sessions WHERE user_id = ? AND submitted_at IS NOT NULL`);
  const perCategory = db.prepare(`
    SELECT category, COUNT(*) AS attempts,
           AVG(100.0 * score / total) AS avg_percent,
           MAX(100.0 * score / total) AS best_percent
    FROM quiz_sessions WHERE user_id = ? AND submitted_at IS NOT NULL
    GROUP BY category ORDER BY category`);
  const mistakes = db.prepare(`
    SELECT q.category, q.difficulty, q.question, a.answer AS your_answer, q.correct_answer,
           s.submitted_at
    FROM session_answers a
    JOIN quiz_sessions s ON s.id = a.session_id
    JOIN questions q ON q.id = a.question_id
    WHERE s.user_id = ? AND a.is_correct = 0
    ORDER BY s.submitted_at DESC, s.id DESC, a.question_id
    LIMIT ?`);

  return {
    create: ({ userId, category, difficulty, questionIds, startedAt, timeLimitSec }) => Number(
      insert.run(userId, category, difficulty, JSON.stringify(questionIds), startedAt, timeLimitSec, questionIds.length)
        .lastInsertRowid),
    getById(id) {
      const s = byId.get(id);
      return s && { ...s, question_ids: JSON.parse(s.question_ids) };
    },
    /**
     * Record a submission atomically. Returns false if the quiz was already submitted
     * (guards against two submits racing each other).
     */
    saveSubmission: db.transaction((quizId, submittedAt, score, answers) => {
      if (markSubmitted.run(submittedAt, score, quizId).changes === 0) return false;
      for (const a of answers) insertAnswer.run(quizId, a.questionId, a.answer, a.correct ? 1 : 0);
      return true;
    }),
    listResults: (userId) => results.all(userId),
    stats(userId) {
      const o = overall.get(userId);
      return {
        attempts: o.attempts,
        averagePercent: o.answered ? Math.round((100 * o.correct) / o.answered) : null,
        categories: perCategory.all(userId).map((c) => ({
          category: c.category,
          attempts: c.attempts,
          averagePercent: Math.round(c.avg_percent),
          bestPercent: Math.round(c.best_percent),
        })),
      };
    },
    recentMistakes: (userId, limit) => mistakes.all(userId, limit),
  };
}

module.exports = { quizRepository };
