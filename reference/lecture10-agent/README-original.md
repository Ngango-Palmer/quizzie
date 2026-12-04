# ITEC Lecture 10 — Frontend–Backend Integration & the Agentic Approach: Demo Kit

Two demos, both on your laptop. Demo 2 runs with **no API key** (a scripted brain) and switches to a real model with three environment variables.
Requires Node.js 22+.

```bash
unzip Lecture-10_Demo_Apps.zip && cd demos
npm install
```

## Demo 1 — page on :5173, API on :3000 (slides 15–16)
```bash
node 01-frontend-integration/api/server.js        # terminal 1: CORS OFF
node 01-frontend-integration/web/server.js        # terminal 2 → open http://localhost:5173
# click the buttons: the API logs the requests, the browser console shows "blocked by CORS policy"
CORS=on node 01-frontend-integration/api/server.js   # restart terminal 1 → click again: 200 / 400 / 201 / 404
curl -i -X OPTIONS -H "Origin: http://localhost:5173" -H "Access-Control-Request-Method: POST" \
     -H "Access-Control-Request-Headers: content-type" localhost:3000/api/orders   # the preflight answer
```
`web/index.html` contains the one `request()` helper from slide 7 (method, Content-Type, JSON.stringify, `res.ok`, `AbortSignal.timeout`, one try/catch).
`vite.config.example.js` is the dev-proxy alternative (slide 11) for a real Vite project.

## Demo 2 — an agent against the quiz-system API (slides 29–35)
```bash
node 02-agent/cli.js                 # scripted brain: 3 tool calls, stops at the side effect
node 02-agent/cli.js "Which quizzes has maria@yorku.ca not attempted yet? Remind her by e-mail." --approve
node 02-agent/cli.js "Remind nobody@yorku.ca about open quizzes"       # error as observation → honest stop
node 02-agent/server.js              # → http://localhost:3000  (goal in, SSE trace out; "Run with approval")
curl -N "localhost:3000/api/agent?goal=Which%20quizzes%20has%20maria%40yorku.ca%20not%20attempted%20yet%3F"
```
Files: `agent.js` (the loop: step budget, validation, approval gate, audit log) · `tools.js` (JSON-Schema tools + `run()` + `sideEffect` flag) ·
`model.js` (one adapter: OpenAI-compatible chat completions, or the scripted stand-in) · `server.js` (SSE) · `public/index.html` (trace page).

### Use a real model (free tiers, no card — checked Nov 2026; re-check limits)
```bash
# Groq (free tier, fast)
LLM_BASE_URL=https://api.groq.com/openai/v1 LLM_API_KEY=gsk_... LLM_MODEL=llama-3.3-70b-versatile node 02-agent/server.js
# OpenRouter free models
LLM_BASE_URL=https://openrouter.ai/api/v1 LLM_API_KEY=sk-or-... LLM_MODEL=meta-llama/llama-3.3-70b-instruct:free node 02-agent/server.js
# Ollama, local, unlimited
LLM_BASE_URL=http://localhost:11434/v1 LLM_API_KEY=ollama LLM_MODEL=llama3.1 node 02-agent/server.js
# Paid, same code: OpenAI (https://api.openai.com/v1), xAI Grok (https://api.x.ai/v1), Mistral (https://api.mistral.ai/v1)
```
Keys go in the backend's `.env` (never in React, never in git — commit `.env.example`).

## For your project
* Replace `tools.js` with 3–4 of your own routes (one write, `sideEffect: true`); keep `agent.js` as is.
* Log 30 goals: task success, tool accuracy, hallucination rate come straight from the audit log (slide 41).
* Put `search_course_docs` (RAG over pgvector) in the tool list when your agent must cite your documents (slide 37).
