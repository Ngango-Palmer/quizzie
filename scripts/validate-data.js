'use strict';
/**
 * Check the data files against their JSON Schemas before anything trusts them (Lecture 4).
 *
 *   npm run validate:data            Validate data/questions.json and tests/eval/coach-testset.json
 *   npm run validate:data -- --fix   Trim stray whitespace in data/questions.json, save it, then validate again
 *
 * Prints valid questions per category and difficulty, then every problem with its record index.
 * Exits with code 1 if anything is invalid.
 */
const fs = require('node:fs');
const path = require('node:path');
const { normalizeQuestion, validateQuestions, validateTestSet } = require('../src/dataValidation');

const ROOT = path.join(__dirname, '..');
const QUESTIONS_FILE = path.join(ROOT, 'data', 'questions.json');
const TESTSET_FILE = path.join(ROOT, 'tests', 'eval', 'coach-testset.json');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const rel = (file) => path.relative(ROOT, file).replace(/\\/g, '/');

/**
 * Trim every question and save the file in the same layout as before: 2-space JSON, the same
 * line endings (git gives Windows checkouts CRLF) and the same final newline (or none),
 * so git diff only shows the lines that really changed.
 */
function fixQuestions() {
  const raw = fs.readFileSync(QUESTIONS_FILE, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  let text = JSON.stringify(JSON.parse(raw).map(normalizeQuestion), null, 2);
  if (raw.endsWith('\n')) text += '\n';
  fs.writeFileSync(QUESTIONS_FILE, text.replace(/\n/g, eol));
  console.log(`--fix: trimmed whitespace and saved ${rel(QUESTIONS_FILE)}\n`);
}

/** Category x difficulty table with a total row. */
function printTable(byCategory) {
  const header = ['Category', 'easy', 'medium', 'hard', 'total'];
  const rows = Object.entries(byCategory).map(([name, c]) => [name, c.easy, c.medium, c.hard, c.total]);
  // Add up columns 1-4 (easy, medium, hard, total) over all categories.
  const totals = ['Total', ...[1, 2, 3, 4].map((col) => rows.reduce((sum, r) => sum + r[col], 0))];
  const width = Math.max(...[header, ...rows, totals].map((r) => r[0].length));
  for (const r of [header, ...rows, totals]) {
    console.log(`  ${r[0].padEnd(width)}${r.slice(1).map((v) => String(v).padStart(8)).join('')}`);
  }
}

/** Validate the question bank and print the report. Returns true if every question is valid. */
function reportQuestions() {
  const { invalid, summary } = validateQuestions(readJson(QUESTIONS_FILE));
  console.log(`Question bank: ${rel(QUESTIONS_FILE)} (valid questions only)`);
  printTable(summary.byCategory);
  console.log(`\n${summary.total} questions checked: ${summary.valid} valid, ${summary.invalid} invalid`);
  for (const bad of invalid) {
    // JSON.stringify puts the text in quotes, so a trailing space is visible.
    console.log(`  #${bad.index} ${bad.question === null ? '(no question text)' : JSON.stringify(bad.question)}`);
    for (const problem of bad.problems) console.log(`      ${problem}`);
  }
  return summary.invalid === 0;
}

/** Validate the coach test set and print the report. Returns true if it is valid. */
function reportTestSet() {
  const testset = readJson(TESTSET_FILE);
  const { ok, problems } = validateTestSet(testset);
  const count = Array.isArray(testset.items) ? testset.items.length : 0;
  console.log(`\nCoach test set: ${rel(TESTSET_FILE)}: ${count} items, ${ok ? 'valid' : `${problems.length} problem(s)`}`);
  for (const problem of problems) console.log(`  ${problem}`);
  return ok;
}

function main() {
  if (process.argv.includes('--fix')) fixQuestions();
  const questionsOk = reportQuestions();
  const testSetOk = reportTestSet();
  if (!questionsOk || !testSetOk) {
    console.log('\nData is NOT valid. Fix the problems above (npm run validate:data -- --fix trims whitespace).');
    process.exit(1);
  }
  console.log('\nAll data is valid.');
}

try {
  main();
} catch (err) {
  // e.g. a file that is not valid JSON at all
  console.error(`Could not validate the data: ${err.message}`);
  process.exit(1);
}
