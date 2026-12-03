'use strict';
/**
 * The 13 evaluation test cases from the project proposal, run against an in-memory
 * database seeded with the 20 hand-written fixture questions (tests/fixtures/questions.json).
 */
process.env.NODE_ENV = 'test';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { openDatabase, insertQuestions } = require('../src/db');
const { createApp } = require('../src/app');
const fixture = require('./fixtures/questions.json');

let db;
let app;
let clock;

beforeEach(() => {
  db = openDatabase(':memory:');
  insertQuestions(db, fixture);
  clock = { t: Date.UTC(2026, 11, 8, 14, 30) };
  app = createApp({ db, now: () => clock.t });
});

async function newUser(name = 'alice', password = 'correct-horse') {
  const agent = request.agent(app);
  await agent.post('/api/auth/register').send({ username: name, password }).expect(201);
  return agent;
}

function answerKey(questionIds) {
  const get = db.prepare('SELECT correct_answer FROM questions WHERE id = ?');
  return new Map(questionIds.map((id) => [id, get.get(id).correct_answer]));
}

async function startQuiz(agent, body = { category: 'Test Science', difficulty: 'easy', count: 5 }) {
  const res = await agent.post('/api/quizzes').send(body).expect(201);
  return res.body;
}

// ---------- Normal cases ----------

test('TC01 register creates an account, sets a session cookie and stores only a bcrypt hash', async () => {
  const res = await request(app).post('/api/auth/register')
    .send({ username: 'alice', password: 'correct-horse' }).expect(201);
  assert.equal(res.body.user.username, 'alice');
  assert.match(res.headers['set-cookie'][0], /qz_session=.+HttpOnly/);
  const row = db.prepare('SELECT password_hash FROM users WHERE username = ?').get('alice');
  assert.notEqual(row.password_hash, 'correct-horse');
  assert.match(row.password_hash, /^\$2[aby]\$/);
});

test('TC02 starting a quiz returns questions without any correct answers', async () => {
  const agent = await newUser();
  const quiz = await startQuiz(agent);
  assert.equal(quiz.questions.length, 5);
  assert.equal(quiz.timeLimitSec, 150);
  const raw = JSON.stringify(quiz);
  assert.ok(!raw.includes('correct_answer') && !raw.includes('correctAnswer'));
  for (const q of quiz.questions) {
    assert.ok(Array.isArray(q.choices) && q.choices.length >= 2);
    assert.deepEqual(Object.keys(q).sort(), ['choices', 'id', 'question', 'type']);
  }
});

test('TC03 an all-correct submission scores 100% with feedback for every question', async () => {
  const agent = await newUser();
  const quiz = await startQuiz(agent);
  const key = answerKey(quiz.questions.map((q) => q.id));
  const answers = quiz.questions.map((q) => ({ questionId: q.id, answer: key.get(q.id) }));
  clock.t += 60_000;
  const res = await agent.post(`/api/quizzes/${quiz.quizId}/submit`).send({ answers }).expect(200);
  assert.equal(res.body.score, 5);
  assert.equal(res.body.percent, 100);
  assert.equal(res.body.feedback.length, 5);
  assert.ok(res.body.feedback.every((f) => f.correct && f.correctAnswer === f.yourAnswer));
});

test('TC04 a mixed submission (right, wrong, blank) is scored correctly', async () => {
  const agent = await newUser();
  const quiz = await startQuiz(agent);
  const ids = quiz.questions.map((q) => q.id);
  const key = answerKey(ids);
  const answers = [
    { questionId: ids[0], answer: key.get(ids[0]) },  // right
    { questionId: ids[1], answer: key.get(ids[1]) },  // right
    { questionId: ids[2], answer: 'definitely wrong' }, // wrong
    { questionId: ids[3], answer: null },             // blank
    // ids[4] omitted -> also blank
  ];
  const res = await agent.post(`/api/quizzes/${quiz.quizId}/submit`).send({ answers }).expect(200);
  assert.equal(res.body.score, 2);
  assert.equal(res.body.percent, 40);
  const byId = new Map(res.body.feedback.map((f) => [f.questionId, f]));
  assert.equal(byId.get(ids[2]).correct, false);
  assert.equal(byId.get(ids[3]).yourAnswer, null);
  assert.equal(byId.get(ids[4]).yourAnswer, null);
  assert.equal(byId.get(ids[2]).correctAnswer, key.get(ids[2]));
});

test('TC05 history and stats are correct after 3 attempts', async () => {
  const agent = await newUser();
  const plan = [
    { body: { category: 'Test Science', difficulty: 'easy', count: 5 }, right: 5 },
    { body: { category: 'Test Science', difficulty: 'easy', count: 5 }, right: 3 },
    { body: { category: 'Test Computing', difficulty: 'medium', count: 10 }, right: 5 },
  ];
  for (const p of plan) {
    const quiz = await startQuiz(agent, p.body);
    const key = answerKey(quiz.questions.map((q) => q.id));
    const answers = quiz.questions.map((q, i) => ({ questionId: q.id, answer: i < p.right ? key.get(q.id) : 'x' }));
    clock.t += 30_000;
    await agent.post(`/api/quizzes/${quiz.quizId}/submit`).send({ answers }).expect(200);
  }
  const history = await agent.get('/api/results').expect(200);
  assert.equal(history.body.results.length, 3);
  assert.equal(history.body.results[0].category, 'Test Computing'); // newest first

  const stats = await agent.get('/api/stats').expect(200);
  assert.equal(stats.body.attempts, 3);
  assert.equal(stats.body.averagePercent, 65); // 13 correct of 20 answered
  const sci = stats.body.categories.find((c) => c.category === 'Test Science');
  assert.equal(sci.attempts, 2);
  assert.equal(sci.averagePercent, 80); // (100 + 60) / 2
  assert.equal(sci.bestPercent, 100);
});

// ---------- Error cases ----------

test('TC06 registering a duplicate username returns 409', async () => {
  await newUser('alice');
  const res = await request(app).post('/api/auth/register')
    .send({ username: 'ALICE', password: 'another-pass' }).expect(409);
  assert.match(res.body.error, /taken/);
});

test('TC07 logging in with the wrong password returns 401', async () => {
  await newUser('alice', 'correct-horse');
  await request(app).post('/api/auth/login').send({ username: 'alice', password: 'wrong-horse' }).expect(401);
  await request(app).post('/api/auth/login').send({ username: 'alice', password: 'correct-horse' }).expect(200);
});

test('TC08 invalid quiz input returns 400', async () => {
  const agent = await newUser();
  await agent.post('/api/quizzes').send({ category: 'Test Science', difficulty: 'easy', count: 3 }).expect(400);
  await agent.post('/api/quizzes').send({ category: 'Test Science', difficulty: 'easy', count: 21 }).expect(400);
  await agent.post('/api/quizzes').send({ category: 'Test Science', difficulty: 'expert', count: 5 }).expect(400);
  await agent.post('/api/quizzes').send({ difficulty: 'easy', count: 5 }).expect(400);
  await agent.post('/api/quizzes').send({ category: 'Test Science', difficulty: 'easy', count: 11 }).expect(400); // only 10 exist
  await agent.post('/api/quizzes').set('Content-Type', 'application/json').send('{bad json').expect(400);
});

test('TC09 submitting after the time limit returns 409', async () => {
  const agent = await newUser();
  const quiz = await startQuiz(agent); // 5 questions -> 150 s limit (+5 s grace)
  clock.t += 156_000;
  const res = await agent.post(`/api/quizzes/${quiz.quizId}/submit`).send({ answers: [] }).expect(409);
  assert.match(res.body.error, /Time is up/);
});

test('TC10 submitting the same quiz twice returns 409', async () => {
  const agent = await newUser();
  const quiz = await startQuiz(agent);
  await agent.post(`/api/quizzes/${quiz.quizId}/submit`).send({ answers: [] }).expect(200);
  const res = await agent.post(`/api/quizzes/${quiz.quizId}/submit`).send({ answers: [] }).expect(409);
  assert.match(res.body.error, /already been submitted/);
});

test("TC11 submitting another user's quiz returns 403", async () => {
  const alice = await newUser('alice');
  const bob = await newUser('bob');
  const quiz = await startQuiz(alice);
  await bob.post(`/api/quizzes/${quiz.quizId}/submit`).send({ answers: [] }).expect(403);
  // and bob cannot see alice's history
  const bobHistory = await bob.get('/api/results').expect(200);
  assert.equal(bobHistory.body.results.length, 0);
});

test('TC12 logged-out access to protected routes returns 401', async () => {
  for (const [method, url] of [['get', '/api/categories'], ['post', '/api/quizzes'], ['post', '/api/quizzes/1/submit'], ['get', '/api/results'], ['get', '/api/stats']]) {
    await request(app)[method](url).send({}).expect(401);
  }
  // after logout the old cookie no longer works
  const agent = await newUser();
  await agent.get('/api/results').expect(200);
  await agent.post('/api/auth/logout').expect(204);
  await agent.get('/api/results').expect(401);
});

test('TC13 SQL injection input is rejected and does not bypass login', async () => {
  await newUser('alice');
  const payloads = ["' OR '1'='1", "alice' --", "'; DROP TABLE users; --"];
  for (const p of payloads) {
    await request(app).post('/api/auth/login').send({ username: p, password: "' OR '1'='1" }).expect(401);
    await request(app).post('/api/auth/register').send({ username: p, password: 'whatever123' }).expect(400);
  }
  const agent = await newUser('bob');
  await agent.post('/api/quizzes').send({ category: "Test Science' OR 1=1 --", difficulty: 'easy', count: 5 }).expect(400);
  // the users table is intact
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
});
