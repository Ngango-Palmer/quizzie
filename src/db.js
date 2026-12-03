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
  // Delegates to the data layer so the SQL lives in one place.
  const { questionRepository } = require('./repositories/questions');
  return questionRepository(db).insertMany(questions);
}

module.exports = { openDatabase, insertQuestions };
