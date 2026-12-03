'use strict';
/**
 * Data layer. Every SQL statement in the app lives in this folder; routes and services
 * only call these repository functions. Swapping SQLite for PostgreSQL or DynamoDB would
 * mean rewriting these files only.
 */
const { userRepository } = require('./users');
const { sessionRepository } = require('./sessions');
const { questionRepository } = require('./questions');
const { quizRepository } = require('./quizzes');
const { coachLogRepository } = require('./coachLogs');

function createRepositories(db) {
  return {
    db,
    users: userRepository(db),
    sessions: sessionRepository(db),
    questions: questionRepository(db),
    quizzes: quizRepository(db),
    coachLogs: coachLogRepository(db),
  };
}

module.exports = { createRepositories };
