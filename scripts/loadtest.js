'use strict';
/**
 * Performance check from the evaluation plan: median response under 200 ms at 50 concurrent users.
 *
 *   npm run load
 *
 * Starts Quizzie on a random port with a temporary database (seeded from data/questions.json,
 * or the test fixture if that file is missing), logs in a test user, then runs autocannon with
 * 50 concurrent connections for 15 seconds against three authenticated read routes
 * and the start-quiz route. Results are printed and saved to docs/evidence/load-test.txt.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const autocannon = require('autocannon');
const { openDatabase, insertQuestions } = require('../src/db');
const { createApp } = require('../src/app');

const ROOT = path.join(__dirname, '..');
const questionsFile = fs.existsSync(path.join(ROOT, 'data/questions.json'))
  ? path.join(ROOT, 'data/questions.json')
  : path.join(ROOT, 'tests/fixtures/questions.json');

async function main() {
  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'quizzie-load-')), 'load.db');
  const db = openDatabase(dbFile);
  insertQuestions(db, JSON.parse(fs.readFileSync(questionsFile, 'utf8')));
  const category = db.prepare('SELECT category FROM questions GROUP BY category ORDER BY COUNT(*) DESC LIMIT 1').get().category;

  const server = createApp({ db }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const reg = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'loadtester', password: 'load-test-pass' }),
  });
  const cookie = reg.headers.get('set-cookie').split(';')[0];

  const result = await autocannon({
    url: base,
    connections: 50,
    duration: 15,
    headers: { cookie, 'content-type': 'application/json' },
    requests: [
      { method: 'GET', path: '/api/categories' },
      { method: 'GET', path: '/api/results' },
      { method: 'GET', path: '/api/stats' },
      { method: 'POST', path: '/api/quizzes', body: JSON.stringify({ category, difficulty: 'any', count: 10 }) },
    ],
  });
  server.close();
  db.close();

  const lines = [
    `Quizzie load test, ${new Date().toISOString()}`,
    `Machine: ${os.cpus()[0].model}, ${os.cpus().length} cores, Node ${process.version}`,
    `Question bank: ${path.relative(ROOT, questionsFile)}`,
    'Workload: 50 concurrent connections, 15 s, round-robin over GET /api/categories, GET /api/results, GET /api/stats, POST /api/quizzes',
    '',
    `Requests completed: ${result.requests.total}  (${result.requests.average.toFixed(0)} req/s average)`,
    `Errors: ${result.errors}  Timeouts: ${result.timeouts}  Non-2xx: ${result.non2xx}`,
    `Latency median (p50): ${result.latency.p50} ms`,
    `Latency p90: ${result.latency.p90} ms   p99: ${result.latency.p99} ms   max: ${result.latency.max} ms`,
    '',
    `Target "median under 200 ms at 50 concurrent users": ${result.latency.p50 < 200 && result.non2xx === 0 ? 'MET' : 'NOT MET'}`,
  ];
  const out = lines.join('\n');
  console.log(out);
  fs.mkdirSync(path.join(ROOT, 'docs/evidence'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs/evidence/load-test.txt'), `${out}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
