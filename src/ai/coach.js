'use strict';
/**
 * Quizzie Study Coach service: wires the reference-style agent (agent.js + tools.js + model.js)
 * into the web app.
 *
 *   ask(userId, message, history) -> runs the agent for ONE signed-in user; logs latency, tokens and tools
 *   approve(userId, name, args)   -> runs a side-effect tool the user approved (start_quiz)
 */
const { HttpError } = require('../errors');
const { runAgent } = require('./agent');
const { createTools, toolSpecs, validate } = require('./tools');
const { createBrain, MODEL, priceFor } = require('./model');

const MAX_HISTORY = 10;
// USD per million tokens for the model in use (used for the cost-per-100-requests metric).
// The two env variables can still override the price list in model.js.
const PRICE_IN = Number(process.env.COACH_PRICE_INPUT_PER_MTOK || priceFor(MODEL).input);
const PRICE_OUT = Number(process.env.COACH_PRICE_OUTPUT_PER_MTOK || priceFor(MODEL).output);

/** Keep only well-formed {role, content:string} chat turns from client-supplied history. */
function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  const msgs = history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  while (msgs.length && msgs[0].role !== 'user') msgs.shift(); // a conversation must start with the user
  return msgs;
}

/** client: an Anthropic SDK client, or null for the scripted brain. */
function createCoach({ client, repos, quizService, now = Date.now }) {
  const brain = createBrain(client);
  const tools = createTools({ repos, quizService });
  const specs = toolSpecs(tools);

  async function ask(userId, message, history = []) {
    if (typeof message !== 'string' || !message.trim()) throw new HttpError(400, 'Type a question for the coach.');
    if (message.length > 1000) throw new HttpError(400, 'Please keep questions under 1000 characters.');

    const started = now();
    let result;
    let ok = true;
    try {
      result = await runAgent({ brain, tools, toolSpecs: specs, validate }, userId, message.trim(), { history: cleanHistory(history) });
    } catch (err) {
      ok = false;
      throw err;
    } finally {
      const audit = result?.audit ?? [];
      repos.coachLogs.record({
        userId, createdAt: started, latencyMs: now() - started,
        inputTokens: result?.usage.inputTokens ?? 0, outputTokens: result?.usage.outputTokens ?? 0,
        toolsUsed: audit.filter((a) => a.tool || a.blocked).map((a) => a.tool || a.blocked), ok,
      });
    }

    const toolCalls = result.audit
      .filter((a) => a.tool || a.blocked)
      .map((a) => ({ name: a.tool || a.blocked, input: a.args, isError: Boolean(a.result?.error), needsApproval: Boolean(a.blocked) }));
    let reply = result.answer;
    if (result.pendingApproval) {
      const { category, difficulty, count } = result.pendingApproval.args;
      reply = `I can start a ${count}-question ${difficulty === 'any' ? '' : `${difficulty} `}${category} quiz for you. Approve it to begin.`;
    } else if (!reply) {
      reply = 'Sorry, I could not finish that request. Please try rephrasing it.';
    }
    const { inputTokens, outputTokens } = result.usage;
    return {
      reply,
      toolCalls,
      pendingApproval: result.pendingApproval ?? null,
      brain: brain.mode,
      latencyMs: now() - started,
      usage: { inputTokens, outputTokens, costUsd: (inputTokens * PRICE_IN + outputTokens * PRICE_OUT) / 1_000_000 },
    };
  }

  /** The user clicked Approve: validate again (never trust the client either), then run the tool. */
  function approve(userId, name, args) {
    const tool = tools.find((t) => t.name === name && t.sideEffect);
    if (!tool) throw new HttpError(400, 'Nothing to approve with that name.');
    const problem = validate(tool, args);
    if (problem) throw new HttpError(400, problem);
    const result = tool.run(userId, args);
    if (result.error) throw new HttpError(400, result.error);
    return result;
  }

  return { ask, approve, mode: brain.mode };
}

module.exports = { createCoach, cleanHistory, MODEL, PRICE_IN, PRICE_OUT };
