'use strict';
/**
 * Business rules for quizzes. Used by the REST routes AND by the AI coach's start_quiz tool,
 * so the same validation and anti-cheating checks apply no matter who starts a quiz.
 */
const crypto = require('node:crypto');
const { HttpError } = require('../errors');

const DIFFICULTIES = ['easy', 'medium', 'hard', 'any'];
const SECONDS_PER_QUESTION = 30;
const GRACE_SECONDS = 5; // allowance for network delay on submit
const MIN_QUESTIONS = 5;
const MAX_QUESTIONS = 20;

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function createQuizService({ repos, now }) {
  /** Start a quiz. Returns the client payload: questions WITHOUT correct answers. */
  function startQuiz(userId, { category, difficulty = 'any', count } = {}) {
    if (typeof category !== 'string' || category.trim() === '') {
      throw new HttpError(400, 'Choose a category.');
    }
    if (!DIFFICULTIES.includes(difficulty)) {
      throw new HttpError(400, 'Difficulty must be easy, medium, hard or any.');
    }
    if (!Number.isInteger(count) || count < MIN_QUESTIONS || count > MAX_QUESTIONS) {
      throw new HttpError(400, `Number of questions must be a whole number from ${MIN_QUESTIONS} to ${MAX_QUESTIONS}.`);
    }
    const pool = repos.questions.idsFor(category, difficulty);
    if (pool.length < count) {
      throw new HttpError(400, `Only ${pool.length} questions are available for that choice. Pick fewer questions or another difficulty.`);
    }

    const questionIds = shuffle(pool).slice(0, count);
    const timeLimitSec = count * SECONDS_PER_QUESTION;
    const startedAt = now();
    const quizId = repos.quizzes.create({ userId, category, difficulty, questionIds, startedAt, timeLimitSec });

    const questions = questionIds.map((id) => {
      const q = repos.questions.getById(id);
      const choices = q.type === 'boolean' ? ['True', 'False'] : shuffle([q.correct_answer, ...q.incorrect_answers]);
      return { id: q.id, type: q.type, question: q.question, choices }; // no correct answer here
    });
    return { quizId, category, difficulty, timeLimitSec, startedAt: new Date(startedAt).toISOString(), questions };
  }

  /** Validate, score and save a submission. Returns score + per-question feedback. */
  function submitQuiz(userId, quizId, answers) {
    if (!Array.isArray(answers)) throw new HttpError(400, 'answers must be an array.');
    const session = repos.quizzes.getById(quizId);
    if (!session) throw new HttpError(404, 'Quiz not found.');
    if (session.user_id !== userId) throw new HttpError(403, 'This quiz belongs to another user.');
    if (session.submitted_at !== null) throw new HttpError(409, 'This quiz has already been submitted.');

    const elapsedSec = (now() - session.started_at) / 1000;
    if (elapsedSec > session.time_limit_sec + GRACE_SECONDS) {
      throw new HttpError(409, 'Time is up: this quiz can no longer be submitted.');
    }

    const given = new Map();
    for (const a of answers) {
      if (!a || !Number.isInteger(a.questionId) || !session.question_ids.includes(a.questionId)) {
        throw new HttpError(400, 'Each answer must reference a question from this quiz.');
      }
      if (a.answer !== null && a.answer !== undefined && typeof a.answer !== 'string') {
        throw new HttpError(400, 'Each answer must be text or null.');
      }
      given.set(a.questionId, a.answer ?? null);
    }

    const feedback = session.question_ids.map((qid) => {
      const q = repos.questions.getById(qid);
      const answer = given.has(qid) ? given.get(qid) : null;
      const correct = answer !== null && answer === q.correct_answer;
      return { questionId: qid, question: q.question, yourAnswer: answer, correctAnswer: q.correct_answer, correct, explanation: q.explanation };
    });
    const score = feedback.filter((f) => f.correct).length;

    const saved = repos.quizzes.saveSubmission(quizId, now(), score,
      feedback.map((f) => ({ questionId: f.questionId, answer: f.yourAnswer, correct: f.correct })));
    if (!saved) throw new HttpError(409, 'This quiz has already been submitted.');

    return {
      quizId,
      score,
      total: session.total,
      percent: Math.round((score / session.total) * 100),
      elapsedSec: Math.round(elapsedSec),
      feedback,
    };
  }

  return { startQuiz, submitQuiz };
}

module.exports = { createQuizService, SECONDS_PER_QUESTION, GRACE_SECONDS, MIN_QUESTIONS, MAX_QUESTIONS };
