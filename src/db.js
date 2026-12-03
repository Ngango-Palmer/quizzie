'use strict';
const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

/**
 * Open (or create) a SQLite database and make sure the schema exists.
 * Pass ':memory:' for an in-memory database (used by the tests).
 */
function openDatabase(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

/** Insert questions (OpenTDB-shaped objects). Duplicates are skipped. Returns rows inserted. */
function insertQuestions(db, questions) {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO questions
      (category, difficulty, type, question, correct_answer, incorrect_answers, explanation)
    VALUES (@category, @difficulty, @type, @question, @correct_answer, @incorrect_answers, @explanation)`);
  const insertAll = db.transaction((rows) => {
    let n = 0;
    for (const q of rows) {
      n += stmt.run({
        category: q.category,
        difficulty: q.difficulty,
        type: q.type,
        question: q.question,
        correct_answer: q.correct_answer,
        incorrect_answers: JSON.stringify(q.incorrect_answers),
        explanation: q.explanation ?? null,
      }).changes;
    }
    return n;
  });
  return insertAll(questions);
}

module.exports = { openDatabase, insertQuestions };
