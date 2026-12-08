'use strict';
// src/ai/model.js — the agent's brain, behind ONE function, as in the reference:
//   complete(messages, toolSpecs) -> { content, tool_calls, refused, usage, raw }
//
// Extended from the Lecture 10 reference (reference/lecture10-agent/model.js):
//   - The reference spoke the OpenAI-compatible chat format over fetch (Groq, OpenRouter, Ollama…).
//     We use Anthropic Claude through the official SDK. This adapter converts the reference's
//     provider-neutral transcript (system / user / assistant+tool_calls / tool messages) into
//     Claude's Messages format (tool_use and tool_result blocks), so agent.js needs no
//     provider-specific code.
//   - It adds token usage (for the cost metric) and refusal handling, and keeps Claude's raw
//     assistant content so it can be sent back unchanged on the next step.
//   - Like the reference, it falls back to a SCRIPTED brain when no API key is set, so the app,
//     the demo and the tests run without a key. The UI labels that mode clearly.

const DEFAULT_MODEL = 'claude-opus-5-5';
const MODEL = process.env.COACH_MODEL || DEFAULT_MODEL;
// How much the model thinks before answering. 'low' keeps the coach fast and cheap, and all three
// models we compare (Opus, Sonnet and Haiku 5.5) support it.
const EFFORT = 'low';

// USD per million tokens (Anthropic's list prices), used for the cost-per-100-requests metric.
// Haiku's price is for prompts up to 100K tokens; ours are about 2.5K.
const PRICING = {
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
};

/** Prices for a model id. An unknown model is charged at Opus prices, so cost is never under-reported. */
function priceFor(model) {
  return PRICING[model] ?? PRICING[DEFAULT_MODEL];
}

/** Convert the neutral transcript to Claude's { system, messages } shape. */
function toClaude(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const out = [];
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'assistant') {
      if (m.raw) out.push({ role: 'assistant', content: m.raw }); // Claude's own blocks, sent back unchanged
      else {
        const content = [];
        if (m.content) content.push({ type: 'text', text: m.content });
        for (const c of m.tool_calls ?? []) content.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args });
        out.push({ role: 'assistant', content: content.length ? content : m.content ?? '' });
      }
    } else if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: m.content, is_error: Boolean(m.isError) };
      const prev = out.at(-1);
      // All results for one assistant turn go back in ONE user message.
      if (prev && prev.role === 'user' && Array.isArray(prev.content) && prev.content[0]?.type === 'tool_result') prev.content.push(block);
      else out.push({ role: 'user', content: [block] });
    }
  }
  return { system, messages: out };
}

function claudeBrain(client) {
  return async function complete(messages, toolSpecs) {
    const { system, messages: claudeMessages } = toClaude(messages);
    const request = {
      model: MODEL,
      max_tokens: 4096,
      system,
      messages: claudeMessages,
      tools: toolSpecs.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
      output_config: { effort: EFFORT },
    };
    // If the model declines for a safety reason, the API retries on a fallback model.
    // Only Opus and Sonnet have this server-side fallback (Haiku 5.5 doesn't), so skip it for Haiku.
    if (!/haiku/i.test(MODEL)) {
      request.betas = ['server-side-fallback-2026-07-01'];
      request.fallbacks = 'default';
    }
    const response = await client.beta.messages.create(request);
    const usage = { inputTokens: response.usage?.input_tokens ?? 0, outputTokens: response.usage?.output_tokens ?? 0 };
    if (response.stop_reason === 'refusal') return { content: null, tool_calls: [], refused: true, usage, raw: response.content };
    return {
      content: response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim() || null,
      tool_calls: response.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, name: b.name, args: b.input ?? {} })),
      refused: false,
      usage,
      raw: response.content,
    };
  };
}

/**
 * A stand-in brain (adapted from the reference's scriptedModel): decides the next step from the
 * goal and what has been observed so far, with simple keyword rules instead of language understanding.
 */
function scriptedBrain() {
  return async function complete(messages) {
    const goal = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const start = messages.findLastIndex((m) => m.role === 'user');
    const results = messages.slice(start).filter((m) => m.role === 'tool').map((m) => ({ name: m.name, data: JSON.parse(m.content) }));
    const got = (n) => results.find((r) => r.name === n)?.data;
    const call = (name, args) => ({ content: null, tool_calls: [{ id: `call_${results.length + 1}`, name, args }], refused: false, usage: { inputTokens: 0, outputTokens: 0 } });
    const say = (text) => ({ content: text, tool_calls: [], refused: false, usage: { inputTokens: 0, outputTokens: 0 } });

    if (/wrong|mistake|miss/i.test(goal)) {
      if (!got('get_recent_mistakes')) return call('get_recent_mistakes', { limit: 3 });
      const ms = got('get_recent_mistakes').mistakes;
      return say(ms.length ? `Your recent mistakes: ${ms.map((m) => `"${m.question}" (correct: ${m.correctAnswer})`).join('; ')}.` : 'You have no recorded mistakes yet.');
    }
    if (/quiz|practi[cs]e|test me/i.test(goal) && /start|make|give|create|quiz me|practi/i.test(goal)) {
      if (!got('list_categories')) return call('list_categories', {});
      const cat = got('list_categories').categories.find((c) => goal.toLowerCase().includes(c.name.toLowerCase()));
      if (!cat) return say(`Which category? Options: ${got('list_categories').categories.map((c) => c.name).join(', ')}.`);
      const difficulty = (goal.match(/\b(easy|medium|hard)\b/i) || [])[1]?.toLowerCase() ?? 'any';
      const count = Number((goal.match(/\b(\d{1,2})\b/) || [])[1]) || 10;
      if (!got('start_quiz')) return call('start_quiz', { category: cat.name, difficulty, count });
      return say('Your quiz is ready.');
    }
    if (/categor|topics? (are|can)/i.test(goal)) {
      if (!got('list_categories')) return call('list_categories', {});
      return say(`Categories: ${got('list_categories').categories.map((c) => `${c.name} (${c.total})`).join(', ')}.`);
    }
    if (!got('get_my_stats')) return call('get_my_stats', {});
    const s = got('get_my_stats');
    if (!s.attempts) return say("You haven't finished any quizzes yet. Start one and I'll track your progress.");
    const sorted = [...s.categories].sort((a, b) => a.averagePercent - b.averagePercent);
    return say(`You have taken ${s.attempts} quizzes with an overall average of ${s.averagePercent}%. Weakest: ${sorted[0].category} (${sorted[0].averagePercent}%). Strongest: ${sorted.at(-1).category} (${sorted.at(-1).averagePercent}%).`);
  };
}

/** Pick the brain: Claude when a client is given, otherwise the scripted stand-in. */
function createBrain(client) {
  return client
    ? { complete: claudeBrain(client), mode: `Claude (${MODEL})` }
    : { complete: scriptedBrain(), mode: 'scripted (no API key)' };
}

module.exports = { createBrain, toClaude, MODEL, DEFAULT_MODEL, EFFORT, PRICING, priceFor };
