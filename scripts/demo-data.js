'use strict';
/**
 * A fixed, known quiz history for the evaluation user. Because the history is deterministic,
 * every expected answer in tests/eval/coach-testset.json is known in advance (the labels).
 *
 *   attempt  category          difficulty  questions  correct  percent
 *   1        Computers         medium      10         8        80
 *   2        History           easy        10         4        40
 *   3        Science & Nature  any         10         7        70
 *   4        Film              hard         5         3        60
 *   5        Computers         easy        10         9        90   (most recent)
 *
 * Totals: 5 attempts, 31 / 45 correct = 69% overall.
 * Per category: Computers 85% avg (best 90%, 2 attempts), Science & Nature 70%, Film 60%, History 40%.
 * Never attempted: General Knowledge, Geography, Music, Sports.
 */
const DEMO_PLAN = [
  { category: 'Computers', difficulty: 'medium', count: 10, correct: 8 },
  { category: 'History', difficulty: 'easy', count: 10, correct: 4 },
  { category: 'Science & Nature', difficulty: 'any', count: 10, correct: 7 },
  { category: 'Film', difficulty: 'hard', count: 5, correct: 3 },
  { category: 'Computers', difficulty: 'easy', count: 10, correct: 9 },
];

/** Create the demo user (if needed) and insert the planned, already-submitted quizzes. Returns the user id. */
function seedDemoUser(repos, { username = 'eval_demo', passwordHash = '!disabled-login!', startAt = Date.UTC(2026, 10, 20, 15, 0) } = {}) {
  const existing = repos.users.findByUsername(username);
  if (existing) return existing.id;
  const userId = repos.users.create(username, passwordHash);
  DEMO_PLAN.forEach((p, i) => {
    const ids = repos.questions.idsFor(p.category, p.difficulty).slice(0, p.count);
    if (ids.length < p.count) throw new Error(`Not enough ${p.category}/${p.difficulty} questions for the demo history`);
    const startedAt = startAt + i * 24 * 60 * 60 * 1000; // one attempt per day
    const quizId = repos.quizzes.create({ userId, category: p.category, difficulty: p.difficulty,
      questionIds: ids, startedAt, timeLimitSec: p.count * 30 });
    const answers = ids.map((qid, k) => {
      const q = repos.questions.getById(qid);
      const correct = k < p.correct;
      return { questionId: qid, answer: correct ? q.correct_answer : q.incorrect_answers[0], correct };
    });
    repos.quizzes.saveSubmission(quizId, startedAt + 120_000, p.correct, answers);
  });
  return userId;
}

module.exports = { seedDemoUser, DEMO_PLAN };
