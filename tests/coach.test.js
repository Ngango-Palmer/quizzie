'use strict';
/**
 * AI coach route tests. A scripted fake client stands in for the Anthropic API, so these tests
 * check OUR server logic (tool execution, user scoping, validation, logging) without network calls.
 */
process.env.NODE_ENV = 'test';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { openDatabase, insertQuestions } = require('../src/db');
const { createApp } = require('../src/app');
const fixture = require('./fixtures/questions.json');

/** Fake Anthropic client: returns the scripted responses in order and records every request. */
function fakeClient(script) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        create: async (params) => {
          calls.push(JSON.parse(JSON.stringify(params)));
          const next = script.shift();
          if (!next) throw new Error('fake client: no scripted response left');
          return { usage: { input_tokens: 100, output_tokens: 20 }, ...next };
        },
      },
    },
  };
}
const toolUse = (id, name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] });
const text = (t) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] });

let db;
beforeEach(() => {
  db = openDatabase(':memory:');
  insertQuestions(db, fixture);
});

async function loggedIn(app, name = 'alice') {
  const agent = request.agent(app);
  await agent.post('/api/auth/register').send({ username: name, password: 'correct-horse' }).expect(201);
  return agent;
}

test('CO01 coach returns 503 when no AI client is configured', async () => {
  const agent = await loggedIn(createApp({ db }));
  const res = await agent.post('/api/coach').send({ message: 'hi' }).expect(503);
  assert.match(res.body.error, /not configured/);
});

test('CO02 coach requires login and a non-empty message', async () => {
  const app = createApp({ db, aiClient: fakeClient([]) });
  await request(app).post('/api/coach').send({ message: 'hi' }).expect(401);
  const agent = await loggedIn(app);
  await agent.post('/api/coach').send({ message: '   ' }).expect(400);
  await agent.post('/api/coach').send({ message: 'x'.repeat(1001) }).expect(400);
});

test('CO03 the server executes the tool Claude picks, scoped to the logged-in user', async () => {
  const client = fakeClient([toolUse('t1', 'get_my_stats', {}), text('You have taken 0 quizzes so far.')]);
  const app = createApp({ db, aiClient: client });
  const agent = await loggedIn(app);
  const res = await agent.post('/api/coach').send({ message: 'How am I doing?' }).expect(200);

  assert.equal(res.body.reply, 'You have taken 0 quizzes so far.');
  assert.deepEqual(res.body.toolCalls.map((t) => t.name), ['get_my_stats']);
  // Second request to Claude carries the tool result produced by OUR database query.
  const toolResult = client.calls[1].messages.at(-1).content[0];
  assert.equal(toolResult.type, 'tool_result');
  assert.equal(toolResult.tool_use_id, 't1');
  assert.deepEqual(JSON.parse(toolResult.content), { attempts: 0, averagePercent: null, categories: [] });
  // Request shape: our tools are offered and no user id is ever exposed to the model.
  assert.deepEqual(client.calls[0].tools.map((t) => t.name), ['get_my_stats', 'get_recent_mistakes', 'list_categories', 'start_quiz']);
  assert.ok(!JSON.stringify(client.calls[0].tools).includes('user_id'));
});

test('CO04 start_quiz tool creates a real quiz for the user, without answers', async () => {
  const client = fakeClient([
    toolUse('t1', 'start_quiz', { category: 'Test Science', difficulty: 'easy', count: 5 }),
    text('Your 5-question easy Test Science quiz is ready.'),
  ]);
  const agent = await loggedIn(createApp({ db, aiClient: client }));
  const res = await agent.post('/api/coach').send({ message: 'Quiz me on science' }).expect(200);
  assert.equal(res.body.quiz.questions.length, 5);
  assert.ok(!JSON.stringify(res.body.quiz).includes('correct'));
  // The quiz is owned by alice and can be submitted through the normal route.
  await agent.post(`/api/quizzes/${res.body.quiz.quizId}/submit`).send({ answers: [] }).expect(200);
});

test('CO05 invalid tool input goes back to Claude as an error so it can correct itself', async () => {
  const client = fakeClient([
    toolUse('t1', 'start_quiz', { category: 'Astrology', difficulty: 'easy', count: 5 }),
    text('That category does not exist.'),
  ]);
  const agent = await loggedIn(createApp({ db, aiClient: client }));
  const res = await agent.post('/api/coach').send({ message: 'astrology quiz' }).expect(200);
  const toolResult = client.calls[1].messages.at(-1).content[0];
  assert.equal(toolResult.is_error, true);
  assert.match(toolResult.content, /Only 0 questions/);
  assert.equal(res.body.toolCalls[0].isError, true);
  assert.equal(res.body.quiz, null);
});

test("CO06 a user's coach only ever sees their own mistakes", async () => {
  const app = createApp({ db, aiClient: fakeClient([toolUse('t1', 'get_recent_mistakes', { limit: 5 }), text('ok')]) });
  // bob makes a mistake
  const bob = await loggedIn(app, 'bob');
  const quiz = (await bob.post('/api/quizzes').send({ category: 'Test Science', difficulty: 'easy', count: 5 })).body;
  await bob.post(`/api/quizzes/${quiz.quizId}/submit`).send({ answers: [{ questionId: quiz.questions[0].id, answer: 'wrong' }] }).expect(200);
  // alice asks for her mistakes
  const aliceClient = fakeClient([toolUse('t1', 'get_recent_mistakes', { limit: 5 }), text('none')]);
  const alice = await loggedIn(createApp({ db, aiClient: aliceClient }), 'alice');
  await alice.post('/api/coach').send({ message: 'what did I get wrong?' }).expect(200);
  // The data the server handed to Claude for alice contains none of bob's mistakes.
  const toolResult = aliceClient.calls[1].messages.at(-1).content[0];
  assert.deepEqual(JSON.parse(toolResult.content), { mistakes: [] });
  // Sanity check: bob really does have mistakes in the database.
  assert.ok(db.prepare('SELECT COUNT(*) AS n FROM session_answers WHERE is_correct = 0').get().n > 0);
  const logged = db.prepare('SELECT COUNT(*) AS n FROM coach_logs').get().n;
  assert.equal(logged, 1);
});

test('CO07 refusals and unknown tools are handled; every request is logged with latency and tokens', async () => {
  const client = fakeClient([toolUse('t1', 'drop_tables', {}), { stop_reason: 'refusal', content: [] }]);
  const agent = await loggedIn(createApp({ db, aiClient: client }));
  const res = await agent.post('/api/coach').send({ message: 'do something bad' }).expect(200);
  assert.match(res.body.reply, /can't help/);
  assert.equal(res.body.toolCalls[0].isError, true);
  const log = db.prepare('SELECT * FROM coach_logs').get();
  assert.equal(log.input_tokens, 200);
  assert.equal(log.output_tokens, 40);
  assert.ok(log.latency_ms >= 0);
  const evalRes = await request(createApp({ db })).get('/api/evaluation').expect(200);
  assert.equal(evalRes.body.live.requests, 1);
});
