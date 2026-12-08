'use strict';
/**
 * Data validation tests (Lecture 4: validate before you trust). The question bank, the API test
 * fixtures and the labelled coach test set must pass their JSON Schemas, and broken records must
 * be rejected with a message that says what is wrong.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeQuestion, validateQuestions, validateTestSet } = require('../src/dataValidation');
const questions = require('../data/questions.json');
const fixture = require('./fixtures/questions.json');
const testset = require('./eval/coach-testset.json');

const CATEGORIES = ['Computers', 'Film', 'General Knowledge', 'Geography', 'History', 'Music', 'Science & Nature', 'Sports'];

// A valid record; each bad case below breaks one thing about it.
const good = {
  category: 'Test Science',
  difficulty: 'easy',
  type: 'multiple',
  question: 'What is H2O?',
  correct_answer: 'Water',
  incorrect_answers: ['Salt', 'Sand', 'Air'],
  explanation: null,
};
const without = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

test('DV01 the committed question bank is valid: 600 questions, 25 per category and difficulty', () => {
  const { valid, invalid, summary } = validateQuestions(questions);
  assert.deepEqual(invalid, []);
  assert.equal(valid.length, 600);
  assert.equal(summary.total, 600);
  assert.deepEqual(Object.keys(summary.byCategory).sort(), CATEGORIES);
  for (const [name, counts] of Object.entries(summary.byCategory)) {
    assert.deepEqual(counts, { easy: 25, medium: 25, hard: 25, total: 75 }, name);
  }
});

test('DV02 no question or answer in the question bank has leading or trailing whitespace', () => {
  questions.forEach((q, i) => {
    for (const text of [q.category, q.question, q.correct_answer, ...q.incorrect_answers]) {
      assert.equal(text, text.trim(), `question #${i}: ${JSON.stringify(text)}`);
    }
  });
});

test('DV03 the 20 API test fixtures pass validation', () => {
  const { valid, invalid } = validateQuestions(fixture);
  assert.deepEqual(invalid, []);
  assert.equal(valid.length, 20);
});

test('DV04 the coach test set passes its schema, has at least 30 items and unique ids', () => {
  const { ok, problems } = validateTestSet(testset);
  assert.deepEqual(problems, []);
  assert.equal(ok, true);
  assert.ok(testset.items.length >= 30);
  const ids = testset.items.map((item) => item.id);
  assert.equal(new Set(ids).size, ids.length);
});

// [what is wrong, the list to validate (the LAST record is the bad one), expected problem message]
const badCases = [
  ['a missing field', [without(good, 'correct_answer')], /^must have required property 'correct_answer'$/],
  ['a bad difficulty', [{ ...good, difficulty: 'impossible' }], /^\/difficulty must be equal to one of the allowed values/],
  ['an extra property', [{ ...good, points: 10 }], /additional property "points"/],
  ['a true/false question with 3 incorrect answers',
    [{ ...good, type: 'boolean', correct_answer: 'True', incorrect_answers: ['False', 'Maybe', 'Never'] }],
    /^\/incorrect_answers must NOT have more than 1 items$/],
  ['a multiple-choice question with 2 incorrect answers', [{ ...good, incorrect_answers: ['Salt', 'Sand'] }],
    /^\/incorrect_answers must NOT have fewer than 3 items$/],
  ['a correct answer repeated in incorrect_answers', [{ ...good, incorrect_answers: ['Water', 'Sand', 'Air'] }],
    /correct_answer also appears in incorrect_answers/],
  ['a whitespace-padded answer', [{ ...good, correct_answer: 'Water ' }],
    /^\/correct_answer must not start or end with whitespace: "Water "$/],
  ['a duplicate question in the list', [good, { ...good }], /^duplicate: the same question and correct answer/],
];

badCases.forEach(([what, list, expected], i) => {
  test(`DV${String(5 + i).padStart(2, '0')} rejects ${what} with a helpful message`, () => {
    const { valid, invalid } = validateQuestions(list);
    assert.equal(valid.length, list.length - 1);
    assert.equal(invalid.length, 1);
    assert.equal(invalid[0].index, list.length - 1);
    const { problems } = invalid[0];
    assert.ok(problems.some((p) => expected.test(p)), `got: ${problems.join(' | ')}`);
    // Ajv's vague 'must match "then" schema' line is filtered out.
    assert.ok(!problems.some((p) => p.includes('"then"')), `got: ${problems.join(' | ')}`);
  });
});

test('DV13 normalizeQuestion trims every text field and does not change its input', () => {
  const raw = {
    category: ' Film ',
    difficulty: 'easy ',
    type: ' multiple',
    question: 'Which film star has his statue in Leicester Square? ',
    correct_answer: ' Charlie Chaplin',
    incorrect_answers: ['Rowan Atkinson ', ' Paul Newman', 'Alfred Hitchcock'],
    explanation: '   ',
  };
  const before = structuredClone(raw);
  const clean = normalizeQuestion(raw);
  assert.deepEqual(clean, {
    category: 'Film',
    difficulty: 'easy',
    type: 'multiple',
    question: 'Which film star has his statue in Leicester Square?',
    correct_answer: 'Charlie Chaplin',
    incorrect_answers: ['Rowan Atkinson', 'Paul Newman', 'Alfred Hitchcock'],
    explanation: null, // blank explanation becomes null
  });
  assert.deepEqual(raw, before); // input untouched
  assert.notEqual(clean.incorrect_answers, raw.incorrect_answers); // a new array, not the same one
  assert.equal(validateQuestions([raw]).invalid.length, 1);
  assert.equal(validateQuestions([clean]).valid.length, 1);
  assert.equal(normalizeQuestion({ ...raw, explanation: null }).explanation, null);
  assert.equal(normalizeQuestion({ ...raw, explanation: ' Hidden in the corner. ' }).explanation, 'Hidden in the corner.');
});

test('DV14 the test-set check rejects a duplicate id, an unknown tool and a check without values', () => {
  const broken = structuredClone(testset);
  broken.items[1].id = broken.items[0].id;          // duplicate id
  broken.items[2].expectedTools = ['get_weather'];  // the coach has no such tool
  delete broken.items[3].check.values;              // contains_all with nothing to look for
  const { ok, problems } = validateTestSet(broken);
  assert.equal(ok, false);
  assert.ok(problems.includes(`duplicate id ${testset.items[0].id}`), problems.join(' | '));
  assert.ok(problems.some((p) => p.startsWith('/items/2/expectedTools/0 must be equal to one of the allowed values')), problems.join(' | '));
  assert.ok(problems.includes("/items/3/check must have required property 'values'"), problems.join(' | '));
});

test('DV15 edge cases: a true/false wrong choice must be True or False, a broken first copy does not block a good one, inner line breaks are fine', () => {
  const tf = { ...good, type: 'boolean', correct_answer: 'True', incorrect_answers: ['Maybe'] };
  assert.match(validateQuestions([tf]).invalid[0].problems.join(' '), /incorrect_answers\/0 must be equal to one of the allowed values \(True, False\)/);

  const result = validateQuestions([{ ...good, difficulty: 'impossible' }, { ...good }]);
  assert.deepEqual(result.invalid.map((bad) => bad.index), [0]);
  assert.equal(result.summary.valid, 1);

  assert.equal(validateQuestions([{ ...good, question: 'Line one\nline two?' }]).summary.valid, 1);
});

test('DV16 a tool_args label must use the same types as the start_quiz tool (count is an integer 5-20)', () => {
  const copy = structuredClone(testset);
  copy.items.find((item) => item.check.type === 'tool_args').check.args.count = ['5'];
  const { ok, problems } = validateTestSet(copy);
  assert.equal(ok, false);
  assert.match(problems.join(' '), /args\/count\/0 must be integer/);
});
