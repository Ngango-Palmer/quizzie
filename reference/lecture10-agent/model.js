// 02-agent/model.js — the agent's brain, behind ONE function: complete(messages, toolSpecs) → { content, tool_calls }
// Real model: any OpenAI-compatible chat endpoint (Groq, OpenRouter, Ollama, xAI, OpenAI, Mistral…) via 3 env vars:
//   LLM_BASE_URL=https://api.groq.com/openai/v1  LLM_API_KEY=gsk_…  LLM_MODEL=llama-3.3-70b-versatile
// No env vars → a SCRIPTED brain that plans the same way for the demo goal, so the loop runs with zero keys.
async function complete(messages, toolSpecs) {
  if (process.env.LLM_BASE_URL) return realModel(messages, toolSpecs);
  return scriptedModel(messages);
}

async function realModel(messages, toolSpecs) {
  const res = await fetch(process.env.LLM_BASE_URL.replace(/\/$/, "") + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.LLM_API_KEY },   // key lives on the SERVER
    body: JSON.stringify({ model: process.env.LLM_MODEL, messages, tools: toolSpecs, tool_choice: "auto", temperature: 0 }),
  });
  if (!res.ok) throw new Error("LLM HTTP " + res.status + ": " + (await res.text()).slice(0, 200));
  const msg = (await res.json()).choices[0].message;
  return { content: msg.content, tool_calls: (msg.tool_calls ?? []).map(c => ({ id: c.id, name: c.function.name, args: JSON.parse(c.function.arguments || "{}") })) };
}

// A stand-in brain: decides the next step from what has been observed so far (exactly what a real model does, minus the language)
function scriptedModel(messages) {
  const goal = messages.find(m => m.role === "user")?.content ?? "";
  const email = (goal.match(/[\w.+-]+@[\w.-]+/) || [])[0];
  const results = messages.filter(m => m.role === "tool").map(m => ({ name: m.name, data: JSON.parse(m.content) }));
  const got = (n) => results.find(r => r.name === n)?.data;
  const call = (name, args) => ({ content: null, tool_calls: [{ id: "call_" + (results.length + 1), name, args }] });
  if (!got("find_student")) return call("find_student", { email });
  if (got("find_student").error) return { content: "I could not find a student with that e-mail, so I did nothing.", tool_calls: [] };
  if (!got("list_missing_quizzes")) return call("list_missing_quizzes", { studentId: got("find_student").id });
  const missing = got("list_missing_quizzes");
  if (!missing.length) return { content: `${got("find_student").name} has attempted every quiz — no reminder needed.`, tool_calls: [] };
  if (!got("send_reminder") && /remind/i.test(goal))
    return call("send_reminder", { studentId: got("find_student").id, message: `Reminder: ${missing.map(q => `${q.title} (due ${q.due})`).join(", ")} still open.` });
  return { content: `${got("find_student").name} still has ${missing.length} quiz(zes) open: ${missing.map(q => q.title).join(", ")}.` + (got("send_reminder") ? ` A reminder was e-mailed to ${got("send_reminder").to}.` : ""), tool_calls: [] };
}
module.exports = { complete, mode: () => process.env.LLM_BASE_URL ? `real (${process.env.LLM_MODEL})` : "scripted (no API key)" };
