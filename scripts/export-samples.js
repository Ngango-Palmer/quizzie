'use strict';
/**
 * Export small CSV samples of our data for the final submission (docs/submission/).
 *
 *   npm run export:samples
 *
 * Writes:
 *   questions-sample.csv         the first 2 questions of every category x difficulty (48 rows)
 *   coach-testset-labelled.csv   every item of tests/eval/coach-testset.json with its label (32 rows)
 *   demo-history.csv             the evaluation user's fixed quiz history from scripts/demo-data.js (5 rows)
 *
 * CSV is the usual format for datasets and spreadsheet exports (Lecture 4). We follow RFC 4180:
 * header row first, and a field is wrapped in double quotes only when it contains a comma, a double
 * quote or a line break (inner double quotes are doubled).
 */
const fs = require('node:fs');
const path = require('node:path');
const { DEMO_PLAN } = require('./demo-data');

const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'docs/submission');

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

// ---------- CSV helpers ----------
/** One CSV field. Quoted only when it contains a comma, a double quote, CR or LF. */
function csvField(value) {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Header row first, one line per row, lines joined with \n, and a newline at the end of the file. */
function toCsv(header, rows) {
  return `${[header, ...rows].map((row) => row.map(csvField).join(',')).join('\n')}\n`;
}

function writeCsv(name, header, rows) {
  fs.writeFileSync(path.join(OUT_DIR, name), toCsv(header, rows), 'utf8');
  console.log(`wrote docs/submission/${name} (${rows.length} rows)`);
}

// ---------- 1. question bank sample ----------
// The bank has 25 questions per category and difficulty. Keeping the first 2 of each group means
// every category and every difficulty shows up in the sample: 8 x 3 x 2 = 48 rows.
function questionRows() {
  const taken = {};
  return readJson('data/questions.json')
    .filter((q) => {
      const key = `${q.category}|${q.difficulty}`;
      taken[key] = (taken[key] || 0) + 1;
      return taken[key] <= 2;
    })
    .map((q) => [q.category, q.difficulty, q.type, q.question, q.correct_answer, q.incorrect_answers.join(' | ')]);
}

// ---------- 2. labelled coach test set ----------
/** A readable version of an item's check. The grading rules themselves are in grade() in scripts/eval-coach.js. */
function expectedLabel(check) {
  switch (check.type) {
    case 'contains_all':
    case 'contains_any':
    case 'no_quiz_and_contains_any':
      return check.values.join(' | ');
    case 'tool_args': {
      // e.g. "start_quiz category=Computers; difficulty=easy; count=5"
      const args = Object.entries(check.args).map(([name, allowed]) => `${name}=${allowed.join(' or ')}`);
      return `${check.tool} ${args.join('; ')}`;
    }
    case 'mistake_reference':
      return 'reply mentions the correct answer (or the first 25 characters of the question) of any recent mistake by the demo user';
    case 'latest_mistake_answer':
      return 'reply mentions the correct answer to the most recent question the demo user got wrong';
    default:
      throw new Error(`Unknown check type ${check.type}`);
  }
}

function testsetRows() {
  return readJson('tests/eval/coach-testset.json').items.map((item) => [
    item.id, item.group, item.prompt, item.expectedTools.join(' | '), item.check.type, expectedLabel(item.check),
  ]);
}

// ---------- 3. demo user's quiz history ----------
function demoHistoryRows() {
  return DEMO_PLAN.map((p, i) => [i + 1, p.category, p.difficulty, p.count, p.correct, Math.round((100 * p.correct) / p.count)]);
}

// ---------- write the files ----------
fs.mkdirSync(OUT_DIR, { recursive: true });
writeCsv('questions-sample.csv',
  ['category', 'difficulty', 'type', 'question', 'correct_answer', 'incorrect_answers'], questionRows());
writeCsv('coach-testset-labelled.csv',
  ['id', 'group', 'prompt', 'expected_tools', 'check_type', 'expected'], testsetRows());
writeCsv('demo-history.csv',
  ['attempt', 'category', 'difficulty', 'questions', 'correct', 'percent'], demoHistoryRows());
