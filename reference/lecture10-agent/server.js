// 02-agent/server.js — the agent as a backend service: the browser sends a GOAL, the trace streams back over SSE (Lecture 09)
// Run: node server.js → open http://localhost:3000     (the API key — if any — stays in process.env on this server)
const express = require("express");
const path = require("path");
const { runAgent } = require("./agent");
const { mode } = require("./model");
const { sent } = require("./tools");
const app = express();
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/agent", async (req, res) => {
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache" }); res.flushHeaders();
  const emit = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  emit("meta", { brain: mode(), approve: req.query.approve === "1" });
  try { const result = await runAgent(String(req.query.goal || ""), { approve: req.query.approve === "1", emit }); emit("done", { audit: result.audit.length, pending: result.pendingApproval ?? null }); }
  catch (err) { emit("error", { message: err.message }); }
  res.end();
});
app.get("/api/sent", (req, res) => res.json(sent));
app.listen(3000, () => console.log("agent service on http://localhost:3000  — brain:", mode()));
