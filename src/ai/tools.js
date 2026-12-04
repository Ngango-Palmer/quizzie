'use strict';
// src/ai/tools.js — the agent's hands. Each tool = a JSON-Schema description (what the model sees)
// + a run() function (what OUR server executes).
//
// Extended from the Lecture 10 reference (reference/lecture10-agent/tools.js):
//   - The reference used in-memory arrays (students, quizzes, attempts). These tools call our real
//     repository layer and quiz service, so the agent works on the live SQLite data.
//   - run() receives the logged-in user's id from the SERVER session, never from the model.
//     That is why no tool has a userId/studentId parameter: the model cannot ask about other users.
//   - Following the reference rule "one write, sideEffect: true": start_quiz creates data, so it is
//     gated behind human approval in agent.js.
//   - validate() is the reference's validator, extended to check enum values and integer ranges.
const { HttpError } = require('../errors');

function createTools({ repos, quizService }) {
  return [
    {
      name: 'get_my_stats', sideEffect: false,
      description: "The signed-in user's quiz statistics: total attempts, overall average percent, and per-category attempts, average percent and best percent. Use for any question about scores, averages, progress, strongest or weakest topics.",
      parameters: { type: 'object', properties: {}, required: [] },
      run: (userId) => repos.quizzes.stats(userId),
    },
    {
      name: 'get_recent_mistakes', sideEffect: false,
      description: 'Questions the signed-in user most recently answered wrong or left blank, newest first, with their answer and the correct answer.',
      parameters: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 20, description: 'How many mistakes to return (1-20).' } }, required: ['limit'] },
      run: (userId, { limit }) => ({
        mistakes: repos.quizzes.recentMistakes(userId, limit).map((m) => ({
          category: m.category, difficulty: m.difficulty, question: m.question,
          yourAnswer: m.your_answer, correctAnswer: m.correct_answer,
        })),
      }),
    },
    {
      name: 'list_categories', sideEffect: false,
      description: 'Every quiz category with how many easy, medium and hard questions it has.',
      parameters: { type: 'object', properties: {}, required: [] },
      run: () => ({ categories: repos.questions.categories() }),
    },
    {
      name: 'start_quiz', sideEffect: true,
      description: 'Create a new timed quiz for the signed-in user. Creates data, so the user must approve it.',
      parameters: {
        type: 'object',
        properties: {
          category: { type: 'string', description: 'Exact category name from list_categories.' },
          difficulty: { type: 'string', enum: ['easy', 'medium', 'hard', 'any'] },
          count: { type: 'integer', minimum: 5, maximum: 20, description: 'Number of questions (5-20). Use 10 if the user did not say.' },
        },
        required: ['category', 'difficulty', 'count'],
      },
      run: (userId, args) => {
        try {
          return { quiz: quizService.startQuiz(userId, args) };
        } catch (err) {
          if (err instanceof HttpError) return { error: err.message }; // e.g. unknown category -> the model can correct itself
          throw err;
        }
      },
    },
  ];
}

// What the model is shown: name, description and schema, never the run() code.
function toolSpecs(tools) {
  return tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
}

// Never trust model output blindly: required keys present, declared type, enum and range respected.
function validate(tool, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'arguments must be an object';
  for (const k of tool.parameters.required) if (!(k in args)) return `missing argument "${k}"`;
  for (const [k, v] of Object.entries(args)) {
    const spec = tool.parameters.properties[k];
    if (!spec) return `unknown argument "${k}"`;
    if (spec.type === 'integer' ? !Number.isInteger(v) : typeof v !== spec.type) return `argument "${k}" must be ${spec.type}`;
    if (spec.enum && !spec.enum.includes(v)) return `argument "${k}" must be one of ${spec.enum.join(', ')}`;
    if (spec.minimum !== undefined && v < spec.minimum) return `argument "${k}" must be at least ${spec.minimum}`;
    if (spec.maximum !== undefined && v > spec.maximum) return `argument "${k}" must be at most ${spec.maximum}`;
  }
  return null;
}

module.exports = { createTools, toolSpecs, validate };
