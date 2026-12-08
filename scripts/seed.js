'use strict';
/**
 * Seed the question bank.
 *
 *   npm run seed           Download from Open Trivia DB, save data/questions.json, load into SQLite
 *   npm run seed:offline   Load the committed data/questions.json only (no network)
 *
 * Open Trivia DB allows one request every 5 seconds per IP, so a full online seed takes ~2-3 minutes.
 *
 * Every question is trimmed and checked against data/schema/question.schema.json first
 * (src/dataValidation.js); only valid questions are saved and inserted.
 */
const fs = require('node:fs');
const path = require('node:path');
const { openDatabase } = require('../src/db');
const { createRepositories } = require('../src/repositories');
const { normalizeQuestion, validateQuestions } = require('../src/dataValidation');

try { process.loadEnvFile(path.join(__dirname, '..', '.env')); } catch { /* optional */ }

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'quizzie.db');
const EXPORT_FILE = path.join(__dirname, '..', 'data', 'questions.json');

// 8 Open Trivia DB categories (id -> display name used in Quizzie)
const CATEGORIES = {
  9: 'General Knowledge',
  11: 'Film',
  12: 'Music',
  17: 'Science & Nature',
  18: 'Computers',
  21: 'Sports',
  22: 'Geography',
  23: 'History',
};
const DIFFICULTIES = ['easy', 'medium', 'hard'];

// Questions we corrected by hand during the data clean-up (old text, already trimmed -> new text).
// tidyStoredText() uses this to fix a database seeded from the old file in place.
const RENAMED_QUESTIONS = {
  "In Alfred Hitchcock's film 'Psycho' it is said he used chocolate syrup to simulate the blood in the famous shower scene from":
    "In Alfred Hitchcock's film 'Psycho' it is said he used chocolate syrup to simulate the blood in the famous shower scene.",
};
const PER_REQUEST = 25;
const DELAY_MS = 5500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const decode = (s) => decodeURIComponent(s);

async function fetchBatch(catId, difficulty) {
  // Ask for 25; if the API does not have that many (response_code 1), ask for fewer.
  for (const amount of [PER_REQUEST, 15, 10, 5]) {
    const url = `https://opentdb.com/api.php?amount=${amount}&category=${catId}&difficulty=${difficulty}&encode=url3986`;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(url);
      const body = await res.json();
      await sleep(DELAY_MS);
      if (body.response_code === 0) return body.results;
      if (body.response_code === 5) continue; // rate limited: wait and retry
      if (body.response_code === 1) break;    // not enough questions: try a smaller amount
      throw new Error(`Open Trivia DB returned code ${body.response_code} for ${url}`);
    }
  }
  return [];
}

async function downloadAll() {
  const all = [];
  for (const [catId, name] of Object.entries(CATEGORIES)) {
    for (const difficulty of DIFFICULTIES) {
      const batch = await fetchBatch(catId, difficulty);
      for (const q of batch) {
        all.push({
          category: name,
          difficulty: decode(q.difficulty),
          type: decode(q.type),
          question: decode(q.question),
          correct_answer: decode(q.correct_answer),
          incorrect_answers: q.incorrect_answers.map(decode),
        });
      }
      console.log(`${name.padEnd(18)} ${difficulty.padEnd(6)} +${batch.length}  (total ${all.length})`);
    }
  }
  return all;
}

function dedupe(questions) {
  const seen = new Set();
  return questions.filter((q) => {
    const key = `${q.question}|${q.correct_answer}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Validate before we trust (Lecture 4): check every question against the JSON Schema,
 * report the rejected ones and return only the valid ones.
 */
function keepValid(questions) {
  const { valid, invalid, summary } = validateQuestions(questions);
  console.log(`Validated ${summary.total} questions: ${summary.valid} valid, ${summary.invalid} rejected`);
  for (const bad of invalid.slice(0, 10)) console.log(`  #${bad.index} ${bad.problems.join('; ')}`);
  if (invalid.length > 10) console.log(`  ... and ${invalid.length - 10} more (run npm run validate:data for the full list)`);
  return valid;
}

async function main() {
  const offline = process.argv.includes('--offline');
  let questions;
  if (offline) {
    questions = JSON.parse(fs.readFileSync(EXPORT_FILE, 'utf8')).map(normalizeQuestion);
    console.log(`Loaded ${questions.length} questions from ${path.relative(process.cwd(), EXPORT_FILE)}`);
  } else {
    let existing = [];
    if (fs.existsSync(EXPORT_FILE)) existing = JSON.parse(fs.readFileSync(EXPORT_FILE, 'utf8'));
    const downloaded = await downloadAll();
    // Keep any team-written explanations already in the export file.
    const explanations = new Map(existing.filter((q) => q.explanation).map((q) => [`${q.question}|${q.correct_answer}`, q.explanation]));
    // Trim before de-duplicating, so " Hola" from the API and "Hola" in our file count as the same question.
    questions = dedupe([...existing, ...downloaded].map(normalizeQuestion)).map((q) => ({
      ...q,
      explanation: explanations.get(`${q.question}|${q.correct_answer}`) ?? q.explanation ?? null,
    }));
  }

  questions = keepValid(questions);

  if (!offline) {
    // Only validated questions are written to the export file.
    fs.writeFileSync(EXPORT_FILE, JSON.stringify(questions, null, 2));
    console.log(`Saved ${questions.length} unique questions to ${path.relative(process.cwd(), EXPORT_FILE)}`);
  }

  const db = openDatabase(DB_FILE);
  const repos = createRepositories(db);
  // INSERT OR IGNORE matches on the exact (question, correct_answer) text. A database seeded from an
  // older copy of the file (before we trimmed the whitespace) is cleaned in place first, so the
  // insert below finds those questions instead of adding second copies.
  const tidied = repos.questions.tidyStoredText(RENAMED_QUESTIONS);
  if (tidied) console.log(`Cleaned ${tidied} questions saved from an older version of the file.`);
  const inserted = repos.questions.insertMany(questions);
  const n = repos.questions.count();
  console.log(`Inserted ${inserted} new questions. Database now holds ${n}.`);
  // Safety net: only warn (exit code stays 0) so a deploy is not aborted.
  if (n > questions.length) {
    console.warn(`Warning: the database has ${n - questions.length} more questions than the file. ` +
      'Rows from an older version of data/questions.json are still in it: reseed a fresh database or migrate the old rows.');
  }
  db.close();
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
