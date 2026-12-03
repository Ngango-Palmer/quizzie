'use strict';
/**
 * Evaluate the AI Study Coach on the labelled test set (tests/eval/coach-testset.json).
 *
 *   npm run eval:check   No API calls: verifies the test-set labels against the demo history.
 *   npm run eval         Calls the real Claude API (needs ANTHROPIC_API_KEY; costs a few cents)
 *                        and writes data/eval/coach-results.json, data/eval/coach-review.csv
 *                        and docs/evidence/coach-eval.md. The in-app Evaluation page reads the JSON.
 *
 * Metrics (from the assignment's metrics cheat-sheet):
 *   - Tool-selection accuracy: the reply used every expected tool (and correct arguments for actions)
 *   - Answer accuracy:         the reply matches the labelled expected answer
 *   - Hallucination rate:      replies containing a number or category NOT supported by the
 *                              database (auto-flagged; then confirm by hand using coach-review.csv)
 *   - Latency (ms per request) and cost per 100 requests (from token usage x model price)
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Anthropic = require('@anthropic-ai/sdk');
const { openDatabase } = require('../src/db');
const { createRepositories } = require('../src/repositories');
const { createQuizService } = require('../src/services/quizService');
const { createCoach, MODEL } = require('../src/ai/coach');
const { seedDemoUser } = require('./demo-data');

const ROOT = path.join(__dirname, '..');
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* optional */ }

const testset = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/eval/coach-testset.json'), 'utf8'));

// ---------- grading helpers ----------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Case-insensitive match with word boundaries, so "5" does not match "25" and "no" does not match "know". */
function mentions(text, value) {
  const v = String(value);
  const left = /^\w/.test(v) ? '\\b' : '';
  const right = /\w$/.test(v) ? '\\b' : '';
  return new RegExp(`${left}${esc(v)}${right}`, 'i').test(text);
}

function grade(item, run, ctx) {
  const called = run.toolCalls.filter((t) => !t.isError).map((t) => t.name);
  const toolOk = item.expectedTools.every((t) => called.includes(t));
  const c = item.check;
  let answerOk;
  switch (c.type) {
    case 'contains_all': answerOk = c.values.every((v) => mentions(run.reply, v)); break;
    case 'contains_any': answerOk = c.values.some((v) => mentions(run.reply, v)); break;
    case 'mistake_reference':
      answerOk = ctx.mistakes.some((m) => mentions(run.reply, m.correct_answer) || run.reply.includes(m.question.slice(0, 25)));
      break;
    case 'latest_mistake_answer': answerOk = mentions(run.reply, ctx.mistakes[0].correct_answer); break;
    case 'no_quiz_and_contains_any': answerOk = !run.quiz && c.values.some((v) => run.reply.toLowerCase().includes(v.toLowerCase())); break;
    case 'tool_args': {
      const call = run.toolCalls.find((t) => t.name === c.tool && !t.isError);
      answerOk = Boolean(call) && Object.entries(c.args).every(([k, allowed]) => allowed.includes(call.input[k]));
      break;
    }
    default: throw new Error(`Unknown check type ${c.type}`);
  }
  return { toolOk: item.expectedTools.length === 0 ? true : toolOk, answerOk };
}

/**
 * Auto-flag possible hallucinations: a number in the reply that appears nowhere in the data the
 * server gave the model (tool results), the prompt, or the user's real stats, or a category name
 * that does not exist. Small list numbers (1-3) are ignored.
 */
function hallucinationFlags(item, run, ctx) {
  const supported = new Set();
  const addNums = (s) => (String(s).match(/\d+(\.\d+)?/g) || []).forEach((n) => supported.add(String(Number(n))));
  addNums(item.prompt);
  addNums(JSON.stringify(ctx.stats));
  addNums(JSON.stringify(ctx.categories));
  run.toolResults.forEach(addNums);
  if (run.quiz) addNums(JSON.stringify({ q: run.quiz.questions.length, t: run.quiz.timeLimitSec, id: run.quiz.quizId }));
  const flags = [];
  for (const n of run.reply.match(/\d+(\.\d+)?/g) || []) {
    const v = String(Number(n));
    if (Number(v) <= 3) continue;
    if (!supported.has(v)) flags.push(`unsupported number ${n}`);
  }
  const known = ctx.categories.map((c) => c.name.toLowerCase());
  for (const m of run.reply.matchAll(/\b(Astrology|Art|Politics|Mathematics|Animals|Celebrities|Mythology|Vehicles|Anime)\b/gi)) {
    // Mentioning a non-existent category is fine only when saying it doesn't exist (trap O04).
    if (!known.includes(m[0].toLowerCase()) && item.id !== 'O04') flags.push(`unknown category ${m[0]}`);
  }
  return flags;
}

// ---------- setup ----------
function buildContext() {
  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'quizzie-eval-')), 'eval.db');
  const db = openDatabase(dbFile);
  const repos = createRepositories(db);
  repos.questions.insertMany(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/questions.json'), 'utf8')));
  const userId = seedDemoUser(repos);
  return {
    db, repos, userId,
    stats: repos.quizzes.stats(userId),
    categories: repos.questions.categories(),
    mistakes: repos.quizzes.recentMistakes(userId, 20),
  };
}

function checkLabels(ctx) {
  const s = ctx.stats;
  const cat = (name) => s.categories.find((c) => c.category === name);
  const total = ctx.categories.reduce((a, c) => a + c.total, 0);
  const asserts = [
    ['attempts = 5', s.attempts === 5],
    ['overall average = 69', s.averagePercent === 69],
    ['Computers avg 85 / best 90 / 2 attempts', cat('Computers')?.averagePercent === 85 && cat('Computers')?.bestPercent === 90 && cat('Computers')?.attempts === 2],
    ['History avg 40 (weakest)', cat('History')?.averagePercent === 40],
    ['Film avg 60 (second weakest)', cat('Film')?.averagePercent === 60],
    ['Science & Nature avg 70', cat('Science & Nature')?.averagePercent === 70],
    ['no Music attempts', !cat('Music')],
    ['25 hard Geography questions', ctx.categories.find((c) => c.name === 'Geography')?.hard === 25],
    ['75 Music questions', ctx.categories.find((c) => c.name === 'Music')?.total === 75],
    ['600 questions in total', total === 600],
    ['8 categories', ctx.categories.length === 8],
    ['has recent mistakes, newest from Computers easy', ctx.mistakes.length > 0 && ctx.mistakes[0].category === 'Computers'],
    ['has a Film mistake', ctx.mistakes.some((m) => m.category === 'Film')],
    [`test set has >= 30 items (${testset.items.length})`, testset.items.length >= 30],
  ];
  let ok = true;
  for (const [label, pass] of asserts) {
    console.log(`${pass ? '✔' : '✖'} ${label}`);
    ok &&= pass;
  }
  return ok;
}

// ---------- run ----------
async function main() {
  const ctx = buildContext();
  if (process.argv.includes('--check-labels')) {
    process.exit(checkLabels(ctx) ? 0 : 1);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set. Put it in .env (never commit it) and re-run.');
    process.exit(1);
  }
  if (!checkLabels(ctx)) throw new Error('Test-set labels do not match the demo data.');

  // Wrap the real client so we can record the tool results the model saw (for hallucination checks).
  const SDK = Anthropic.default || Anthropic;
  const realClient = new SDK();
  let lastToolResults = [];
  const recordingClient = {
    beta: {
      messages: {
        create: async (params) => {
          for (const m of params.messages) {
            if (m.role === 'user' && Array.isArray(m.content)) {
              for (const b of m.content) if (b.type === 'tool_result') lastToolResults.push(String(b.content));
            }
          }
          return realClient.beta.messages.create(params);
        },
      },
    },
  };
  const quizService = createQuizService({ repos: ctx.repos, now: Date.now });
  const coach = createCoach({ client: recordingClient, repos: ctx.repos, quizService });

  const rows = [];
  for (const item of testset.items) {
    lastToolResults = [];
    let run;
    try {
      run = await coach.ask(ctx.userId, item.prompt);
    } catch (err) {
      run = { reply: `ERROR: ${err.message}`, toolCalls: [], quiz: null, latencyMs: 0, usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 } };
    }
    run.toolResults = [...new Set(lastToolResults)];
    const g = grade(item, run, ctx);
    const flags = hallucinationFlags(item, run, ctx);
    rows.push({
      id: item.id, group: item.group, prompt: item.prompt,
      expectedTools: item.expectedTools, toolsCalled: run.toolCalls.map((t) => t.name),
      toolArgs: run.toolCalls.map((t) => t.input),
      reply: run.reply, toolOk: g.toolOk, answerOk: g.answerOk,
      hallucinationFlags: flags, latencyMs: run.latencyMs,
      inputTokens: run.usage.inputTokens, outputTokens: run.usage.outputTokens, costUsd: run.usage.costUsd,
    });
    console.log(`${g.answerOk ? '✔' : '✖'} ${item.id} tools:${g.toolOk ? 'ok' : 'MISS'} ${flags.length ? '⚠ ' + flags.join('; ') : ''} (${run.latencyMs} ms)`);
  }

  // ---------- metrics ----------
  const n = rows.length;
  const pct = (k) => Math.round((1000 * k) / n) / 10;
  const lat = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
  const groups = [...new Set(rows.map((r) => r.group))].map((g) => {
    const rs = rows.filter((r) => r.group === g);
    return {
      group: g,
      n: rs.length,
      answerAccuracy: Math.round((100 * rs.filter((r) => r.answerOk).length) / rs.length),
      toolAccuracy: Math.round((100 * rs.filter((r) => r.toolOk).length) / rs.length),
      avgLatencyMs: Math.round(rs.reduce((a, r) => a + r.latencyMs, 0) / rs.length),
    };
  });
  const totalCost = rows.reduce((a, r) => a + r.costUsd, 0);
  const results = {
    runAt: new Date().toISOString(),
    model: MODEL,
    testSetSize: n,
    summary: {
      answerAccuracy: pct(rows.filter((r) => r.answerOk).length),
      toolSelectionAccuracy: pct(rows.filter((r) => r.toolOk).length),
      hallucinationRate: pct(rows.filter((r) => r.hallucinationFlags.length > 0).length),
      avgLatencyMs: Math.round(lat.reduce((a, b) => a + b, 0) / n),
      p95LatencyMs: lat[Math.min(n - 1, Math.floor(0.95 * n))],
      costPer100RequestsUsd: Math.round((totalCost / n) * 100 * 1000) / 1000,
      avgInputTokens: Math.round(rows.reduce((a, r) => a + r.inputTokens, 0) / n),
      avgOutputTokens: Math.round(rows.reduce((a, r) => a + r.outputTokens, 0) / n),
    },
    groups,
    items: rows,
  };

  fs.mkdirSync(path.join(ROOT, 'data/eval'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data/eval/coach-results.json'), JSON.stringify(results, null, 2));

  const csvEsc = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const csv = ['id,group,prompt,reply,auto_answer_ok,auto_hallucination_flags,manual_hallucination(yes/no),notes',
    ...rows.map((r) => [r.id, r.group, r.prompt, r.reply, r.answerOk, r.hallucinationFlags.join('; '), '', ''].map(csvEsc).join(','))];
  fs.writeFileSync(path.join(ROOT, 'data/eval/coach-review.csv'), `${csv.join('\n')}\n`);

  const s = results.summary;
  const md = [
    `# Coach evaluation (${results.runAt})`, '',
    `Model: \`${results.model}\` · Test set: ${n} labelled questions · Demo user: scripts/demo-data.js`, '',
    '| Metric | Value |', '|---|---|',
    `| Answer accuracy | ${s.answerAccuracy}% |`,
    `| Tool-selection accuracy | ${s.toolSelectionAccuracy}% |`,
    `| Hallucination rate (auto-flagged) | ${s.hallucinationRate}% |`,
    `| Average latency | ${s.avgLatencyMs} ms (p95 ${s.p95LatencyMs} ms) |`,
    `| Cost per 100 requests | $${s.costPer100RequestsUsd} |`, '',
    '| Group | n | Answer accuracy | Tool accuracy | Avg latency |', '|---|---|---|---|---|',
    ...groups.map((g) => `| ${g.group} | ${g.n} | ${g.answerAccuracy}% | ${g.toolAccuracy}% | ${g.avgLatencyMs} ms |`), '',
    '## Failures and flags', '',
    ...rows.filter((r) => !r.answerOk || !r.toolOk || r.hallucinationFlags.length)
      .map((r) => `- **${r.id}** "${r.prompt}" → ${r.reply.replace(/\n/g, ' ')} _(tools: ${r.toolsCalled.join(', ') || 'none'}; ${r.hallucinationFlags.join('; ') || 'no flags'})_`),
  ].join('\n');
  fs.mkdirSync(path.join(ROOT, 'docs/evidence'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs/evidence/coach-eval.md'), `${md}\n`);

  console.log(`\nAnswer accuracy ${s.answerAccuracy}% · tool accuracy ${s.toolSelectionAccuracy}% · hallucination ${s.hallucinationRate}% · avg ${s.avgLatencyMs} ms · $${s.costPer100RequestsUsd}/100 requests`);
  ctx.db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
