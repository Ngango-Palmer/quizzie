'use strict';
/**
 * Data layer tests (Lecture 8 repository pattern). These call the repository functions directly,
 * with no Express app in front, so a failure here points at the SQL and not at a route.
 * Every timestamp is passed in, so the results never depend on the real clock.
 */
const fs = require('node:fs');
const path = require('node:path');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase, insertQuestions } = require('../src/db');
const { createRepositories } = require('../src/repositories');
const { seedDemoUser } = require('../scripts/demo-data');
const fixture = require('./fixtures/questions.json');

const T0 = Date.UTC(2026, 11, 1, 9, 0); // fixed "now" for every test
const MIN = 60_000;

let db;
let repos;

beforeEach(() => {
  db = openDatabase(':memory:');
  insertQuestions(db, fixture);
  repos = createRepositories(db);
});

const makeUser = (name = 'alice') => repos.users.create(name, 'not-a-real-hash');

/** Start a quiz on the first `count` questions of a category. Returns { id, ids }. */
function startQuiz(userId, category, difficulty, count, startedAt) {
  const ids = repos.questions.idsFor(category, difficulty).slice(0, count);
  const id = repos.quizzes.create({ userId, category, difficulty, questionIds: ids, startedAt, timeLimitSec: count * 30 });
  return { id, ids };
}

/**
 * Submit a quiz. `marks` has one entry per question: true = right, false = wrong, null = left blank.
 * Returns whatever saveSubmission returns (true, or false if it was already submitted).
 */
function submit(quiz, marks, submittedAt) {
  const answers = quiz.ids.map((qid, i) => {
    const q = repos.questions.getById(qid);
    if (marks[i] === null) return { questionId: qid, answer: null, correct: false };
    return { questionId: qid, answer: marks[i] ? q.correct_answer : q.incorrect_answers[0], correct: marks[i] };
  });
  const score = marks.filter((m) => m === true).length;
  return repos.quizzes.saveSubmission(quiz.id, submittedAt, score, answers);
}

/** Start and submit in one go (submitted one minute after it started). */
function takeQuiz(userId, category, difficulty, marks, submittedAt) {
  const quiz = startQuiz(userId, category, difficulty, marks.length, submittedAt - MIN);
  submit(quiz, marks, submittedAt);
  return quiz;
}

// Read the table directly so the test checks what was really stored (api.test.js does the same).
const answerRows = (quizId) => db.prepare('SELECT COUNT(*) AS n FROM session_answers WHERE session_id = ?').get(quizId).n;

// ---------- questions ----------

test('DL01 questions.categories() gives per-difficulty counts and totals that match the fixture', () => {
  // Sorted by category name, and difficulties with no questions show up as 0.
  assert.deepEqual(repos.questions.categories(), [
    { name: 'Test Computing', easy: 0, medium: 10, hard: 0, total: 10 },
    { name: 'Test Science', easy: 10, medium: 0, hard: 0, total: 10 },
  ]);
  assert.equal(repos.questions.count(), 20);
});

test("DL02 questions.idsFor() with 'any' returns every difficulty, a specific difficulty filters", () => {
  // The fixture has one difficulty per category, so add a hard one to tell 'any' and 'easy' apart.
  repos.questions.insertMany([{ category: 'Test Science', difficulty: 'hard', type: 'boolean',
    question: 'Light travels faster than sound.', correct_answer: 'True', incorrect_answers: ['False'] }]);

  const any = repos.questions.idsFor('Test Science', 'any');
  const easy = repos.questions.idsFor('Test Science', 'easy');
  const hard = repos.questions.idsFor('Test Science', 'hard');
  assert.equal(any.length, 11);
  assert.equal(easy.length, 10);
  assert.equal(hard.length, 1);
  assert.deepEqual(any, [...easy, ...hard]); // ordered by id, the new question was inserted last
  assert.deepEqual(repos.questions.idsFor('Test Science', 'medium'), []);
  assert.deepEqual(repos.questions.idsFor('Geography', 'any'), []);
});

test('DL03 questions.getById() parses incorrect_answers into an array, undefined for a missing id', () => {
  const id = repos.questions.idsFor('Test Science', 'easy')[0];
  const q = repos.questions.getById(id);
  assert.equal(q.question, fixture[0].question);
  assert.equal(q.correct_answer, fixture[0].correct_answer);
  assert.ok(Array.isArray(q.incorrect_answers));
  assert.deepEqual(q.incorrect_answers, fixture[0].incorrect_answers);
  assert.equal(q.explanation, fixture[0].explanation);
  assert.equal(repos.questions.getById(99999), undefined);
});

test('DL04 questions.insertMany() returns the number inserted and skips duplicates', () => {
  // beforeEach already loaded the fixture, so use a fresh database to see the first insert.
  const fresh = createRepositories(openDatabase(':memory:')).questions;
  assert.equal(fresh.count(), 0);
  assert.equal(fresh.insertMany(fixture), 20);
  assert.equal(fresh.insertMany(fixture), 0); // same (question, correct_answer) pairs -> skipped
  assert.equal(fresh.count(), 20);

  // One new question plus one duplicate: only the new one counts. No explanation is stored as NULL.
  const extra = { category: 'Test Science', difficulty: 'easy', type: 'boolean',
    question: 'Ice is less dense than liquid water.', correct_answer: 'True', incorrect_answers: ['False'] };
  assert.equal(fresh.insertMany([extra, fixture[0]]), 1);
  assert.equal(fresh.count(), 21);
  const extraId = fresh.idsFor('Test Science', 'easy').at(-1);
  assert.equal(fresh.getById(extraId).explanation, null);
});

// ---------- users and login sessions ----------

test('DL05 users.create() and findByUsername() ignore case (column is COLLATE NOCASE)', () => {
  const id = repos.users.create('Alice', 'hash-1');
  assert.equal(typeof id, 'number');
  assert.deepEqual(repos.users.findByUsername('aLiCe'), { id, username: 'Alice', password_hash: 'hash-1' });
  assert.equal(repos.users.findByUsername('bob'), undefined);
  assert.equal(repos.users.count(), 1);
});

test('DL06 users.create() throws on a duplicate username, in any case', () => {
  repos.users.create('alice', 'hash-1');
  assert.throws(() => repos.users.create('alice', 'hash-2'), { code: 'SQLITE_CONSTRAINT_UNIQUE' });
  assert.throws(() => repos.users.create('ALICE', 'hash-2'), { code: 'SQLITE_CONSTRAINT_UNIQUE' });
  assert.equal(repos.users.count(), 1);
});

test('DL07 sessions: create, findUserByToken returns id/username/expires_at, delete removes it', () => {
  const alice = makeUser('alice');
  const bob = makeUser('bob');
  repos.sessions.create('token-alice', alice, T0 + 60 * MIN);
  repos.sessions.create('token-bob', bob, T0 + 60 * MIN);

  assert.deepEqual(repos.sessions.findUserByToken('token-alice'), { id: alice, username: 'alice', expires_at: T0 + 60 * MIN });
  assert.equal(repos.sessions.findUserByToken('no-such-token'), undefined);

  repos.sessions.delete('token-alice');
  assert.equal(repos.sessions.findUserByToken('token-alice'), undefined);
  assert.equal(repos.sessions.findUserByToken('token-bob').id, bob); // only that one token is gone
});

// ---------- quizzes ----------

test('DL08 quizzes.create() returns a numeric id and getById() parses question_ids', () => {
  const alice = makeUser();
  const quiz = startQuiz(alice, 'Test Science', 'easy', 3, T0);
  assert.equal(typeof quiz.id, 'number');

  const row = repos.quizzes.getById(quiz.id);
  assert.deepEqual(row.question_ids, quiz.ids);
  assert.equal(row.user_id, alice);
  assert.equal(row.total, 3); // total comes from the number of question ids
  assert.equal(row.started_at, T0);
  assert.equal(row.time_limit_sec, 90);
  assert.equal(row.submitted_at, null);
  assert.equal(row.score, null);
  assert.equal(repos.quizzes.getById(99999), undefined);
});

test('DL09 quizzes.saveSubmission() writes the answers once, a second submit returns false', () => {
  const alice = makeUser();
  const quiz = startQuiz(alice, 'Test Science', 'easy', 3, T0);

  assert.equal(submit(quiz, [true, false, null], T0 + 2 * MIN), true);
  assert.equal(answerRows(quiz.id), 3);

  // Second submit with a different score and time: rejected, nothing changes.
  assert.equal(submit(quiz, [true, true, true], T0 + 3 * MIN), false);
  assert.equal(answerRows(quiz.id), 3);
  const row = repos.quizzes.getById(quiz.id);
  assert.equal(row.score, 1);
  assert.equal(row.submitted_at, T0 + 2 * MIN);
});

test('DL10 quizzes.saveSubmission() is all-or-nothing when an answer cannot be saved', () => {
  const alice = makeUser();
  const quiz = startQuiz(alice, 'Test Science', 'easy', 2, T0);
  const answers = [
    { questionId: quiz.ids[0], answer: 'H2O', correct: true },
    { questionId: 99999, answer: 'x', correct: false }, // no such question -> foreign key error
  ];
  assert.throws(() => repos.quizzes.saveSubmission(quiz.id, T0 + MIN, 1, answers), { code: 'SQLITE_CONSTRAINT_FOREIGNKEY' });

  // The transaction rolled back, so the quiz can still be submitted properly.
  assert.equal(repos.quizzes.getById(quiz.id).submitted_at, null);
  assert.equal(answerRows(quiz.id), 0);
  assert.equal(submit(quiz, [true, false], T0 + 2 * MIN), true);
  assert.equal(answerRows(quiz.id), 2);
});

test('DL11 quizzes.listResults() skips unsubmitted quizzes and lists the newest submission first', () => {
  const alice = makeUser('alice');
  const bob = makeUser('bob');
  // The first quiz is started first but submitted last, so id order and time order disagree.
  const first = startQuiz(alice, 'Test Science', 'easy', 5, T0);
  const second = startQuiz(alice, 'Test Computing', 'medium', 4, T0 + MIN);
  startQuiz(alice, 'Test Science', 'easy', 5, T0 + 2 * MIN); // never submitted
  submit(second, [true, true, false, false], T0 + 5 * MIN);
  submit(first, [true, true, true, true, false], T0 + 9 * MIN);
  takeQuiz(bob, 'Test Science', 'easy', [true, true, true, true, true], T0 + 20 * MIN);

  const results = repos.quizzes.listResults(alice);
  assert.deepEqual(results.map((r) => r.id), [first.id, second.id]);
  assert.deepEqual(results[0], {
    id: first.id, category: 'Test Science', difficulty: 'easy', score: 4, total: 5,
    started_at: T0, submitted_at: T0 + 9 * MIN,
  });
});

test('DL12 quizzes.stats() for a user with no submitted attempts', () => {
  const alice = makeUser();
  startQuiz(alice, 'Test Science', 'easy', 5, T0); // started but not submitted, so it does not count
  assert.deepEqual(repos.quizzes.stats(alice), { attempts: 0, averagePercent: null, categories: [] });
});

test('DL13 quizzes.stats() rounds percentages (2 of 3 correct -> 67)', () => {
  const alice = makeUser();
  takeQuiz(alice, 'Test Science', 'easy', [true, true, false], T0 + MIN);
  assert.deepEqual(repos.quizzes.stats(alice), {
    attempts: 1,
    averagePercent: 67,
    categories: [{ category: 'Test Science', attempts: 1, averagePercent: 67, bestPercent: 67 }],
  });
});

test('DL14 quizzes.stats() gives per-category average and best', () => {
  const alice = makeUser();
  takeQuiz(alice, 'Test Science', 'easy', [true, true, false], T0 + MIN);            // 2/3 = 66.7%
  takeQuiz(alice, 'Test Science', 'easy', [true, true, true, true, true], T0 + 2 * MIN); // 5/5 = 100%
  const computing = [true, false, false, false, false, false, false, false, false, false];
  takeQuiz(alice, 'Test Computing', 'medium', computing, T0 + 3 * MIN);              // 1/10 = 10%

  const stats = repos.quizzes.stats(alice);
  assert.equal(stats.attempts, 3);
  // Overall is correct / answered across all quizzes: 8 / 18 = 44.4% -> 44
  // (not the average of the three percentages, which would be 59).
  assert.equal(stats.averagePercent, 44);
  assert.deepEqual(stats.categories, [
    { category: 'Test Computing', attempts: 1, averagePercent: 10, bestPercent: 10 },
    { category: 'Test Science', attempts: 2, averagePercent: 83, bestPercent: 100 }, // (66.7 + 100) / 2
  ]);
});

test('DL15 quizzes.recentMistakes() returns wrong and blank answers, newest first, only for that user', () => {
  const alice = makeUser('alice');
  const bob = makeUser('bob');
  // As in DL11, the lower-id quiz is submitted last so "newest first" cannot pass by id order.
  const first = startQuiz(alice, 'Test Science', 'easy', 3, T0);
  const second = startQuiz(alice, 'Test Science', 'easy', 2, T0 + MIN);
  submit(second, [false, true], T0 + 5 * MIN);       // older: 1 wrong
  submit(first, [true, false, null], T0 + 9 * MIN);  // newest: 1 wrong + 1 blank
  // Bob's mistakes are the newest of all and in another category.
  takeQuiz(bob, 'Test Computing', 'medium', [false, false, false], T0 + 20 * MIN);

  const rows = repos.quizzes.recentMistakes(alice, 10);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.category === 'Test Science')); // none of Bob's rows
  assert.deepEqual(rows.map((r) => r.submitted_at), [T0 + 9 * MIN, T0 + 9 * MIN, T0 + 5 * MIN]);

  const wrongQ = repos.questions.getById(first.ids[1]);
  assert.deepEqual(rows[0], {
    category: 'Test Science', difficulty: 'easy', question: wrongQ.question,
    your_answer: wrongQ.incorrect_answers[0], correct_answer: wrongQ.correct_answer, submitted_at: T0 + 9 * MIN,
  });
  assert.equal(rows[1].your_answer, null); // the blank answer is still a mistake
  assert.equal(rows[1].correct_answer, repos.questions.getById(first.ids[2]).correct_answer);

  // The limit cuts the list after the newest submission's two mistakes.
  assert.deepEqual(repos.quizzes.recentMistakes(alice, 2).map((r) => r.submitted_at), [T0 + 9 * MIN, T0 + 9 * MIN]);
  assert.equal(repos.quizzes.recentMistakes(bob, 10).length, 3);
});

// ---------- AI coach server log ----------

test('DL16 coachLogs.record() and summary() count requests, average latency and failures', () => {
  // Empty log: COUNT is 0 and the rest are NULL (the /api/evaluation route turns these into null / 0).
  assert.deepEqual(repos.coachLogs.summary(),
    { requests: 0, avg_latency_ms: null, input_tokens: null, output_tokens: null, failures: null });

  const alice = makeUser();
  repos.coachLogs.record({ userId: alice, createdAt: T0, latencyMs: 100, inputTokens: 500, outputTokens: 40, toolsUsed: ['get_stats'], ok: true });
  repos.coachLogs.record({ userId: alice, createdAt: T0 + MIN, latencyMs: 200, inputTokens: 300, outputTokens: 20, toolsUsed: [], ok: true });
  repos.coachLogs.record({ userId: alice, createdAt: T0 + 2 * MIN, latencyMs: 600, inputTokens: 0, outputTokens: 0, toolsUsed: [], ok: false });

  assert.deepEqual(repos.coachLogs.summary(),
    { requests: 3, avg_latency_ms: 300, input_tokens: 800, output_tokens: 60, failures: 1 });
});

// ---------- demo history (full question bank) ----------

/** Fresh database loaded with the full bank in data/questions.json, like `npm run seed:offline`. */
function bankRepos() {
  const bank = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'questions.json'), 'utf8'));
  const bankDb = openDatabase(':memory:');
  insertQuestions(bankDb, bank);
  return createRepositories(bankDb);
}

test('DL17 seedDemoUser() reproduces the history documented in scripts/demo-data.js', () => {
  const demo = bankRepos();
  const userId = seedDemoUser(demo);
  const stats = demo.quizzes.stats(userId);
  assert.equal(stats.attempts, 5);
  assert.equal(stats.averagePercent, 69); // 31 / 45
  // The full list, so it also proves Music and the other unplayed categories are missing.
  assert.deepEqual(stats.categories, [
    { category: 'Computers', attempts: 2, averagePercent: 85, bestPercent: 90 },
    { category: 'Film', attempts: 1, averagePercent: 60, bestPercent: 60 },
    { category: 'History', attempts: 1, averagePercent: 40, bestPercent: 40 },
    { category: 'Science & Nature', attempts: 1, averagePercent: 70, bestPercent: 70 },
  ]);
});

test('DL18 seedDemoUser() run twice returns the same user and does not add attempts', () => {
  const demo = bankRepos();
  const first = seedDemoUser(demo);
  const second = seedDemoUser(demo);
  assert.equal(second, first);
  assert.equal(demo.users.count(), 1);
  assert.equal(demo.quizzes.stats(first).attempts, 5);
  assert.equal(demo.quizzes.listResults(first).length, 5);
});

test("DL19 the demo user's results are newest first and the newest mistake is from attempt 5", () => {
  const demo = bankRepos();
  const userId = seedDemoUser(demo);
  // Attempts 1 and 5 are both Computers, so check difficulty and score too, or a reversed order would still pass.
  const results = demo.quizzes.listResults(userId);
  assert.deepEqual(results.map((r) => [r.category, r.difficulty, r.score]), [
    ['Computers', 'easy', 9],
    ['Film', 'hard', 3],
    ['Science & Nature', 'any', 7],
    ['History', 'easy', 4],
    ['Computers', 'medium', 8],
  ]);
  const newest = demo.quizzes.recentMistakes(userId, 1)[0];
  assert.equal(newest.category, 'Computers');
  assert.equal(newest.difficulty, 'easy'); // attempt 1 used medium questions
  assert.equal(newest.submitted_at, results[0].submitted_at);
});

test('DL20 questions.tidyStoredText() cleans rows from an older file in place, so re-seeding adds no copies', () => {
  const fresh = openDatabase(':memory:');
  const r = createRepositories(fresh);
  // Rows as an older, untrimmed data file would have stored them.
  const clean = { category: 'Film', difficulty: 'easy', type: 'multiple', question: 'Who directed Jaws?', correct_answer: 'Spielberg', incorrect_answers: ['Lucas', 'Scott', 'Cameron'], explanation: null };
  const renamedOld = { ...clean, question: 'Which film is this from ', correct_answer: 'Jaws' };
  r.questions.insertMany([{ ...clean, question: 'Who directed Jaws? ', correct_answer: ' Spielberg', incorrect_answers: ['Lucas ', 'Scott', 'Cameron'] }, renamedOld]);
  const ids = r.questions.idsFor('Film', 'any');

  const changed = r.questions.tidyStoredText({ 'Which film is this from': 'Which film is this quote from?' });
  assert.equal(changed, 2);
  assert.deepEqual(r.questions.idsFor('Film', 'any'), ids, 'ids stay the same, so quiz history still points at them');
  assert.deepEqual(r.questions.getById(ids[0]), { id: ids[0], ...clean });
  assert.equal(r.questions.getById(ids[1]).question, 'Which film is this quote from?');

  // The cleaned file now matches what is stored: nothing new is inserted, and a second tidy changes nothing.
  assert.equal(r.questions.insertMany([clean, { ...renamedOld, question: 'Which film is this quote from?' }]), 0);
  assert.equal(r.questions.count(), 2);
  assert.equal(r.questions.tidyStoredText({}), 0);
  fresh.close();
});
