'use strict';
/**
 * Quizzie Study Coach: an agentic feature.
 *
 * The user asks something in plain language ("What's my weakest topic? Make me a hard quiz on it").
 * Claude decides WHICH server tool to call; this server EXECUTES the tool against the database for
 * the logged-in user only, sends the result back, and Claude writes the answer from that data.
 *
 * Loop: request -> (Claude asks for tools -> server runs them -> results sent back)* -> final answer.
 */
const { HttpError } = require('../errors');

const MODEL = process.env.COACH_MODEL || 'claude-opus-5-5';
const MAX_TURNS = 5;                 // safety cap on tool-call rounds per question
const MAX_HISTORY = 10;              // previous chat messages kept for context
// USD per million tokens for the default model (used for the cost-per-100-requests metric).
const PRICE_IN = Number(process.env.COACH_PRICE_INPUT_PER_MTOK || 4);
const PRICE_OUT = Number(process.env.COACH_PRICE_OUTPUT_PER_MTOK || 20);

const SYSTEM_PROMPT = `You are the Quizzie Study Coach inside a quiz web app.
You help ONE signed-in user understand their own quiz results and practise.

Rules:
- Any fact about the user's results (scores, averages, attempts, mistakes) must come from a tool result in this conversation. Never guess or invent numbers, categories or questions.
- If the tools show no data for something (for example, a category never attempted), say so plainly.
- Category names must match the list_categories tool exactly. Call it when you are unsure.
- When the user asks for a quiz, call start_quiz, then tell them it is ready (category, difficulty, number of questions).
- You cannot see other users' data and you do not answer questions unrelated to studying with Quizzie; briefly say so and offer quiz help instead.
- Keep answers short: at most 3 sentences or a short list.`;

const TOOLS = [
  {
    name: 'get_my_stats',
    description: "Get the signed-in user's quiz statistics: total attempts, overall average percent, and per-category attempts, average percent and best percent. Use for any question about scores, averages, progress, strongest or weakest topics.",
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: 'get_recent_mistakes',
    description: "Get the questions the signed-in user most recently answered wrong (or left blank), newest first, with their answer and the correct answer.",
    input_schema: {
      type: 'object',
      properties: { limit: { type: 'integer', description: 'How many mistakes to return, 1-20.' } },
      required: ['limit'],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: 'list_categories',
    description: 'List every quiz category with how many easy, medium and hard questions it has.',
    input_schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: 'start_quiz',
    description: 'Create a new timed quiz for the signed-in user. The app opens it for them.',
    input_schema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Exact category name from list_categories.' },
        difficulty: { type: 'string', enum: ['easy', 'medium', 'hard', 'any'] },
        count: { type: 'integer', description: 'Number of questions, 5-20. Use 10 if the user did not say.' },
      },
      required: ['category', 'difficulty', 'count'],
      additionalProperties: false,
    },
    strict: true,
  },
];

/** Run one tool for one user. Returns { content: string, quiz?: object, isError: boolean }. */
function runTool({ repos, quizService }, userId, name, input) {
  try {
    switch (name) {
      case 'get_my_stats':
        return { content: JSON.stringify(repos.quizzes.stats(userId)), isError: false };
      case 'get_recent_mistakes': {
        const limit = Math.min(20, Math.max(1, Number.isInteger(input?.limit) ? input.limit : 5));
        const rows = repos.quizzes.recentMistakes(userId, limit).map((m) => ({
          category: m.category, difficulty: m.difficulty, question: m.question,
          yourAnswer: m.your_answer, correctAnswer: m.correct_answer,
        }));
        return { content: JSON.stringify({ mistakes: rows }), isError: false };
      }
      case 'list_categories':
        return { content: JSON.stringify({ categories: repos.questions.categories() }), isError: false };
      case 'start_quiz': {
        const quiz = quizService.startQuiz(userId, input ?? {});
        const summary = { quizId: quiz.quizId, category: quiz.category, difficulty: quiz.difficulty,
          questions: quiz.questions.length, timeLimitSec: quiz.timeLimitSec };
        return { content: JSON.stringify(summary), quiz, isError: false };
      }
      default:
        return { content: `Unknown tool: ${name}`, isError: true };
    }
  } catch (err) {
    // Validation errors (e.g. a misspelled category) go back to the model so it can correct itself.
    if (err instanceof HttpError) return { content: `Error: ${err.message}`, isError: true };
    throw err;
  }
}

/** Keep only well-formed {role, content:string} pairs from client-supplied history. */
function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  const msgs = history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  while (msgs.length && msgs[0].role !== 'user') msgs.shift(); // API requires a user turn first
  return msgs;
}

/**
 * createCoach({ client, repos, quizService, now })
 * `client` is an Anthropic SDK client (or a test double with the same beta.messages.create shape).
 */
function createCoach({ client, repos, quizService, now = Date.now }) {
  async function ask(userId, message, history = []) {
    if (typeof message !== 'string' || !message.trim()) throw new HttpError(400, 'Type a question for the coach.');
    if (message.length > 1000) throw new HttpError(400, 'Please keep questions under 1000 characters.');

    const started = now();
    const messages = [...cleanHistory(history), { role: 'user', content: message.trim() }];
    const toolCalls = [];
    let quiz = null;
    let inputTokens = 0;
    let outputTokens = 0;
    let reply = '';
    let ok = true;

    try {
      for (let turn = 0; turn < MAX_TURNS; turn++) {
        const response = await client.beta.messages.create({
          model: MODEL,
          max_tokens: 4096,
          system: SYSTEM_PROMPT,
          tools: TOOLS,
          messages,
          output_config: { effort: 'low' },
          // If the model declines for a safety reason, the API retries on a fallback model.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
        });
        inputTokens += response.usage?.input_tokens ?? 0;
        outputTokens += response.usage?.output_tokens ?? 0;

        if (response.stop_reason === 'refusal') {
          reply = "Sorry, I can't help with that. Ask me about your quiz results or to start a quiz.";
          break;
        }

        const toolUses = response.content.filter((b) => b.type === 'tool_use');
        if (response.stop_reason !== 'tool_use' || toolUses.length === 0) {
          reply = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
          break;
        }

        // The model chose tools: run all of them, then send every result back in ONE user message.
        messages.push({ role: 'assistant', content: response.content });
        const results = toolUses.map((tu) => {
          const r = runTool({ repos, quizService }, userId, tu.name, tu.input);
          toolCalls.push({ name: tu.name, input: tu.input, isError: r.isError });
          if (r.quiz) quiz = r.quiz;
          return { type: 'tool_result', tool_use_id: tu.id, content: r.content, is_error: r.isError };
        });
        messages.push({ role: 'user', content: results });
      }
      if (!reply) reply = 'Sorry, I could not finish that request. Please try rephrasing it.';
    } catch (err) {
      ok = false;
      throw err;
    } finally {
      const latencyMs = now() - started;
      repos.coachLogs.record({ userId, createdAt: started, latencyMs, inputTokens, outputTokens,
        toolsUsed: toolCalls.map((t) => t.name), ok });
    }

    const latencyMs = now() - started;
    const costUsd = (inputTokens * PRICE_IN + outputTokens * PRICE_OUT) / 1_000_000;
    return { reply, toolCalls, quiz, latencyMs, usage: { inputTokens, outputTokens, costUsd } };
  }

  return { ask, model: MODEL };
}

module.exports = { createCoach, runTool, TOOLS, SYSTEM_PROMPT, MODEL, PRICE_IN, PRICE_OUT };
