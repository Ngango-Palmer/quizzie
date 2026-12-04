// 02-agent/cli.js — run the agent in the terminal.   node cli.js "goal text" [--approve]
const { runAgent } = require("./agent");
const { mode } = require("./model");
const goal = process.argv[2] || "Which quizzes has maria@yorku.ca not attempted yet? Remind her by e-mail.";
const approve = process.argv.includes("--approve");
console.log("brain:", mode(), "| approve side effects:", approve, "\nGoal:", goal, "\n");
runAgent(goal, { approve, emit: (type, e) => {
  if (type === "action") console.log(`Step ${e.step}  Action:      ${e.name}(${JSON.stringify(e.args)})`);
  if (type === "observation") console.log(`        Observation: ${JSON.stringify(e.result)}`);
  if (type === "needs_approval") console.log(`        ⛔ needs approval: ${e.name}(${JSON.stringify(e.args)}) — re-run with --approve`);
  if (type === "answer") console.log(`\nAnswer: ${e.text}`);
} }).then(r => console.log("\naudit log entries:", r.audit.length));
