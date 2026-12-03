-- Quizzie database schema (SQLite)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Login sessions: random opaque token stored in an httpOnly cookie.
CREATE TABLE IF NOT EXISTS auth_sessions (
  token      TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL            -- epoch milliseconds
);

CREATE TABLE IF NOT EXISTS questions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  category          TEXT    NOT NULL,
  difficulty        TEXT    NOT NULL CHECK (difficulty IN ('easy','medium','hard')),
  type              TEXT    NOT NULL CHECK (type IN ('multiple','boolean')),
  question          TEXT    NOT NULL,
  correct_answer    TEXT    NOT NULL,
  incorrect_answers TEXT    NOT NULL,     -- JSON array of strings
  explanation       TEXT,                 -- optional, team-written
  UNIQUE (question, correct_answer)
);
CREATE INDEX IF NOT EXISTS idx_questions_cat_diff ON questions(category, difficulty);

CREATE TABLE IF NOT EXISTS quiz_sessions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category       TEXT    NOT NULL,
  difficulty     TEXT    NOT NULL,
  question_ids   TEXT    NOT NULL,        -- JSON array, in the order served
  started_at     INTEGER NOT NULL,        -- epoch milliseconds
  time_limit_sec INTEGER NOT NULL,
  submitted_at   INTEGER,                 -- NULL until submitted
  score          INTEGER,
  total          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON quiz_sessions(user_id);

CREATE TABLE IF NOT EXISTS session_answers (
  session_id  INTEGER NOT NULL REFERENCES quiz_sessions(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES questions(id),
  answer      TEXT,                       -- NULL = left blank
  is_correct  INTEGER NOT NULL CHECK (is_correct IN (0,1)),
  PRIMARY KEY (session_id, question_id)
);

-- Server log for the AI coach (latency, token usage, tools called). No message text is stored.
CREATE TABLE IF NOT EXISTS coach_logs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL,           -- epoch milliseconds
  latency_ms    INTEGER NOT NULL,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  tools_used    TEXT    NOT NULL,           -- JSON array of tool names
  ok            INTEGER NOT NULL CHECK (ok IN (0,1))
);
