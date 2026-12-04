// 02-agent/tools.js — the agent's hands. Each tool = a JSON-Schema description (what the model sees) + a function (what YOUR code runs)
// The data is the quiz-system project's: students, quizzes, attempts. Replace with calls to your real API / repository.
const students = [{ id: 1, name: "Maria Chen", email: "maria@yorku.ca" }, { id: 2, name: "Omar Ali", email: "omar@yorku.ca" }];
const quizzes = [{ id: 7, title: "HTTP basics", due: "2026-11-24" }, { id: 8, title: "REST design", due: "2026-11-28" }, { id: 9, title: "Databases", due: "2026-12-02" }];
const attempts = [{ studentId: 1, quizId: 7, score: 90 }, { studentId: 2, quizId: 7, score: 72 }, { studentId: 2, quizId: 8, score: 65 }];
const sent = [];

const tools = [
  { name: "find_student", description: "Look up a student by e-mail address", sideEffect: false,
    parameters: { type: "object", properties: { email: { type: "string" } }, required: ["email"] },
    run: ({ email }) => students.find(s => s.email === email.toLowerCase()) ?? { error: "no student with that e-mail" } },
  { name: "list_missing_quizzes", description: "Quizzes a student has not attempted yet, with due dates", sideEffect: false,
    parameters: { type: "object", properties: { studentId: { type: "integer" } }, required: ["studentId"] },
    run: ({ studentId }) => quizzes.filter(q => !attempts.some(a => a.studentId === studentId && a.quizId === q.id)) },
  { name: "send_reminder", description: "E-mail a reminder to a student. IRREVERSIBLE: needs human approval.", sideEffect: true,
    parameters: { type: "object", properties: { studentId: { type: "integer" }, message: { type: "string" } }, required: ["studentId", "message"] },
    run: ({ studentId, message }) => { const s = students.find(x => x.id === studentId); sent.push({ to: s.email, message }); return { ok: true, to: s.email }; } },
];
// what the model is shown (OpenAI-compatible "function" tools) — never the run() code
const toolSpecs = tools.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));
// a minimal argument validator: required keys present and of the declared type (never trust model output blindly)
function validate(tool, args) {
  for (const k of tool.parameters.required) if (!(k in args)) return `missing argument "${k}"`;
  for (const [k, v] of Object.entries(args)) { const want = tool.parameters.properties[k]?.type; if (!want) return `unknown argument "${k}"`;
    if (want === "integer" ? !Number.isInteger(v) : typeof v !== want) return `argument "${k}" must be ${want}`; }
  return null;
}
module.exports = { tools, toolSpecs, validate, sent };
