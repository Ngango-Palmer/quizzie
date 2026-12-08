'use strict';
/**
 * Validate before you trust (Lecture 4). The question bank and the labelled coach test set are
 * checked against JSON Schemas (draft 2020-12) with Ajv before anything loads or grades with them.
 *
 *   data/schema/question.schema.json      one question record
 *   tests/eval/coach-testset.schema.json  the whole test-set file
 *
 * Used by scripts/seed.js (only valid questions reach SQLite), scripts/validate-data.js
 * (npm run validate:data) and tests/validation.test.js.
 */
const Ajv2020 = require('ajv/dist/2020');
const questionSchema = require('../data/schema/question.schema.json');

// The plain require('ajv') only understands draft-07; 'ajv/dist/2020' is the build for draft 2020-12.
//   allErrors: report every problem in a record, not just the first one
//   verbose:   errors carry the bad value, so we can show it in the report
const ajv = new Ajv2020({ allErrors: true, verbose: true });
// Compile once when the module loads, then reuse for every record.
const checkQuestion = ajv.compile(questionSchema);

// The test-set schema lives under tests/ and is only needed by validate-data and the tests,
// so it is loaded on first use: the production seed never depends on the tests folder.
let testSetSchema;
let checkTestSet;
function loadTestSetSchema() {
  if (!checkTestSet) {
    testSetSchema = require('../tests/eval/coach-testset.schema.json');
    checkTestSet = ajv.compile(testSetSchema);
  }
  return testSetSchema;
}

const TRIMMED_PATTERN = questionSchema.$defs.trimmedText.pattern;

/** Turn one Ajv error into a readable line, e.g. "/difficulty must be equal to one of the allowed values". */
function describeError(err) {
  let message = err.message;
  if (err.keyword === 'enum') message += ` (${err.params.allowedValues.join(', ')})`;
  if (err.keyword === 'additionalProperties') message = `must NOT have additional property "${err.params.additionalProperty}"`;
  // Ajv would print our regex here; say what it means instead and show the value.
  if (err.keyword === 'pattern' && err.params.pattern === TRIMMED_PATTERN) {
    message = `must not start or end with whitespace: ${JSON.stringify(err.data)}`;
  }
  // instancePath is empty for problems with the record itself (e.g. a missing field).
  return `${err.instancePath} ${message}`.trim();
}

/** Readable problems from the last run of a compiled schema. */
function schemaProblems(check) {
  // A failed if/then also adds a vague 'must match "then" schema' error. The real reason
  // (e.g. too many incorrect answers) is reported on its own, so we skip it.
  return (check.errors || []).filter((err) => err.keyword !== 'if').map(describeError);
}

/**
 * Return a cleaned copy of a question: every text field trimmed, and a blank explanation becomes null.
 * The input object is not changed. Missing fields stay missing so validation can still report them.
 */
function normalizeQuestion(q) {
  const copy = { ...q };
  for (const key of ['category', 'difficulty', 'type', 'question', 'correct_answer']) {
    if (typeof copy[key] === 'string') copy[key] = copy[key].trim();
  }
  if (Array.isArray(copy.incorrect_answers)) {
    copy.incorrect_answers = copy.incorrect_answers.map((a) => (typeof a === 'string' ? a.trim() : a));
  }
  if (typeof copy.explanation === 'string') copy.explanation = copy.explanation.trim() || null;
  return copy;
}

/** Count questions per category and difficulty (the table validate-data prints). */
function summarize(total, valid) {
  const byCategory = {};
  for (const q of valid) {
    if (!byCategory[q.category]) byCategory[q.category] = { easy: 0, medium: 0, hard: 0, total: 0 };
    byCategory[q.category][q.difficulty] += 1;
    byCategory[q.category].total += 1;
  }
  return { total, valid: valid.length, invalid: total - valid.length, byCategory };
}

/**
 * Check a list of questions against the schema, plus two rules JSON Schema cannot express:
 *   - the correct answer must not also be one of the incorrect answers
 *   - the same question + correct answer (the database's UNIQUE key) must not appear twice;
 *     the later copy is the invalid one
 *
 * @returns {{ valid: object[], invalid: { index: number, question: string|null, problems: string[] }[],
 *             summary: { total, valid, invalid, byCategory } }}  byCategory counts valid questions only
 */
function validateQuestions(questions) {
  if (!Array.isArray(questions)) throw new TypeError('Expected an array of questions.');
  const valid = [];
  const invalid = [];
  const seen = new Set();
  questions.forEach((q, index) => {
    const problems = checkQuestion(q) ? [] : schemaProblems(checkQuestion);
    if (Array.isArray(q?.incorrect_answers) && q.incorrect_answers.includes(q.correct_answer)) {
      problems.push('/correct_answer also appears in incorrect_answers');
    }
    if (typeof q?.question === 'string') {
      const key = `${q.question}|${q.correct_answer}`;
      if (seen.has(key)) problems.push('duplicate: the same question and correct answer appear earlier in the list');
      // Only a valid copy "claims" the key, so a broken first copy does not block a good later one.
      else if (!problems.length) seen.add(key);
    }
    if (problems.length) invalid.push({ index, question: typeof q?.question === 'string' ? q.question : null, problems });
    else valid.push(q);
  });
  return { valid, invalid, summary: summarize(questions.length, valid) };
}

/**
 * Check the labelled coach test set against its schema, plus a rule the schema cannot express:
 * every id must be unique (the evaluation results and review CSV are keyed by id).
 * @returns {{ ok: boolean, problems: string[] }}
 */
function validateTestSet(testset) {
  loadTestSetSchema();
  const problems = checkTestSet(testset) ? [] : schemaProblems(checkTestSet);
  const ids = Array.isArray(testset?.items) ? testset.items.map((item) => item?.id) : [];
  const repeated = new Set(ids.filter((id, i) => ids.indexOf(id) !== i));
  for (const id of repeated) problems.push(`duplicate id ${id}`);
  return { ok: problems.length === 0, problems };
}

module.exports = {
  normalizeQuestion,
  validateQuestions,
  validateTestSet,
  questionSchema,
  get testSetSchema() { return loadTestSetSchema(); },
};
