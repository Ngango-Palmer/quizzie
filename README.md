# Quizzie: AI-enhanced quiz platform

Quizzie is a quiz web app with server-side scoring and an **AI Study Coach**.
- You pick a category, difficulty and number of questions, then answer against a timer.
- The **server** chooses the questions, keeps the time, scores your attempt, and returns feedback for each question.
- The coach answers questions about your own results ("What's my weakest topic?"). It can also build you a quiz ("Make me a hard quiz on it"). **Claude decides which server tool to call, and the server runs that tool against your data in the database.**

ITEC 4020 A (Fall 2026), AI-Enhanced Client-Server Application project, team **PSJP**:

| Member | Role |
|---|---|
| Nziza Palmer Ngango | Backend: Express API, scoring logic, authentication, AI coach |
| Saad Jamal | Frontend: HTML/CSS/JS client, async calls, results and coach views |
| Jean Paul Fares | Data and testing: database, seed script, test suite, evaluation |

**Live (AWS EC2):** https://16-52-83-13.sslip.io · **Evaluation page:** https://16-52-83-13.sslip.io/#/evaluation

## Built on the instructor's reference code

The coach extends Dr. Amran's **Lecture 10 Demo 2 agent** (the quiz-system agent):
- We kept its loop, step budget, validation, approval gate and audit log.
- We replaced its in-memory tools with our database, and its OpenAI-style adapter with Claude.
- The original files are in [`reference/lecture10-agent/`](reference/lecture10-agent/), unchanged.
- Every difference is explained in [docs/REFERENCE-CODE.md](docs/REFERENCE-CODE.md).

**Without an API key**, the coach falls back to a scripted stand-in brain, as the reference does, so the app and the demo still work. The UI shows which brain answered.

## Choose-Your-Stack

| Layer | Our choice |
|---|---|
| Backend | Node.js / Express 5 |
| Data | SQLite (better-sqlite3), behind a repository layer in `src/repositories/` |
| AWS compute | EC2 virtual machine (Ubuntu 24.04, free tier), with Caddy for HTTPS |
| AI model | Anthropic Claude API (`claude-opus-5-5`), using our own API key |
| Feature type | Agent with tools (study coach) |
| Metrics | Answer accuracy, tool-selection accuracy, hallucination rate, latency and cost, compared across three Claude models (Opus, Sonnet, Haiku 5.5) |

## Architecture

```
Browser (public/: HTML, CSS, JS with fetch + async/await; no full page reloads)
   │  HTTPS, JSON, session cookie (httpOnly, Secure, SameSite=Lax)
   ▼
Caddy on EC2 (HTTPS)  ──►  Express API on EC2 (src/)
                              ├── auth.js          register / login / logout, bcrypt, session middleware
                              ├── quizzes.js       REST routes ─┐
                              ├── results.js       REST routes  ├─► services/quizService.js (rules, scoring)
                              ├── coachRoutes.js   POST /api/coach, GET /api/evaluation
                              │      └── ai/  agent.js (loop) · tools.js (4 tools) · model.js ──► Claude API
                              └── repositories/    data layer: all SQL lives here
                                     ▼
                              SQLite file (users, sessions, questions, quiz_sessions, session_answers, coach_logs)
```

**How the coach works (agentic loop):**
1. The browser posts `{ message }` to `/api/coach`.
2. The server sends the message, the system prompt and four tool definitions to Claude.
3. Claude replies with `tool_use`, for example `get_my_stats`.
4. The **server runs the tool** through the repository layer, for the logged-in user only.
5. The server sends the result back as `tool_result`.
6. Claude writes the final answer from that data.
7. `start_quiz` creates data, so it is a **side-effect tool**. The loop stops at the approval gate and the browser shows **Approve / No thanks**. Only `POST /api/coach/approve` creates the quiz, after validating the request again.

Every request is logged in `coach_logs` with latency, tokens and tools used.

| Tool | What the server runs |
|---|---|
| `get_my_stats` | `quizzes.stats(userId)`: attempts, overall average, per-category average and best score |
| `get_recent_mistakes` | `quizzes.recentMistakes(userId, limit)`: questions answered wrong, with the correct answers |
| `list_categories` | `questions.categories()`: categories with question counts per difficulty |
| `start_quiz` | `quizService.startQuiz(userId, …)`: the same validation as the REST route; answers are never sent |

## API

| Method | Route | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | — | Create an account. 201; 409 if the username is taken; 400 for invalid input |
| POST | `/api/auth/login` / `logout` | — | 200 / 401 · 204 |
| GET | `/api/auth/me` | ✓ | Current user |
| GET | `/api/categories` | ✓ | Categories with counts per difficulty |
| POST | `/api/quizzes` | ✓ | Start a quiz: `{ category, difficulty, count: 5–20 }`. Returns 201, with no answers |
| POST | `/api/quizzes/:id/submit` | ✓ | Score and feedback. 403 if not yours; 409 if already submitted or late |
| GET | `/api/results`, `/api/stats` | ✓ | History and per-category stats |
| POST | `/api/coach` | ✓ | `{ message, history? }` returns `{ reply, toolCalls, pendingApproval, brain, latencyMs, usage }`. 429 or 502 on AI errors |
| POST | `/api/coach/approve` | ✓ | `{ name: "start_quiz", args }` returns 201 `{ quiz }`. The human-in-the-loop step; 400 if invalid |
| GET | `/api/evaluation` | — | Latest evaluation results plus live latency from the server log |
| GET | `/api/health` | — | Liveness, question count, which brain the coach uses |

## Run locally

```bash
npm install
cp .env.example .env          # put your ANTHROPIC_API_KEY here (never commit .env)
npm run seed:offline          # loads data/questions.json (600 Open Trivia DB questions) into SQLite
npm start                     # http://localhost:3000
```

## Tests and evaluation

```bash
npm test               # 68 tests: 13 API, 9 coach, 20 data layer, 16 data validation, 10 eval tooling (no API cost)
npm run coverage       # line coverage of src/
npm run load           # 50 concurrent users for 15 s; writes docs/evidence/load-test.txt
npm run validate:data  # checks data/questions.json and the test set against their JSON Schemas (Ajv)
npm run eval:check     # checks the labelled test set against the demo history (no API calls)
npm run eval           # runs the 32 labelled questions through the real coach (needs a key; a few cents)
npm run eval -- --model claude-haiku-5-5   # same questions on another model; written to data/eval/models/<model>/
npm run eval:compare   # comparison table + chart of every model run (docs/evidence/model-comparison.*)
npm run export:samples # dataset sample and labelled test set as CSV (docs/submission/)
```

**How the coach is evaluated:**
- `tests/eval/coach-testset.json` holds **32 labelled questions** in five groups: stats, mistakes, catalog, actions, and out-of-scope or trap questions.
- Each question is asked as a demo user with a fixed, known quiz history (`scripts/demo-data.js`), so every expected answer is known in advance.
- `npm run eval` writes:
  - `data/eval/coach-results.json`, which the **Evaluation page** in the app reads to show a table and a chart
  - `docs/evidence/coach-eval.md`
  - `data/eval/coach-review.csv`, where the team confirms hallucinations by hand
- The same 32 questions were also run on **Claude Sonnet 5.5 and Haiku 5.5**. Haiku was about 38× cheaper with the same tool accuracy. On hand review it made one hallucination and answered one off-topic question, while Opus and Sonnet made none. See [docs/evidence/model-comparison.md](docs/evidence/model-comparison.md).
- Full method and analysis: [docs/EVALUATION.md](docs/EVALUATION.md).

## Deploy (AWS EC2)

See [docs/AWS-DEPLOY.md](docs/AWS-DEPLOY.md). In short: set the billing alarm, launch an Ubuntu free-tier instance, run `bash scripts/aws/deploy.sh <ip> <key.pem>`, then put the API key in `/etc/quizzie.env` on the server.

## Security

| Threat | Mitigation |
|---|---|
| Leaked secrets | The API key exists only in `.env` (locally) or `/etc/quizzie.env` (on EC2), never in Git. `.env` is git-ignored |
| Stolen passwords | Only bcrypt hashes are stored |
| Session theft | Random opaque token in an `httpOnly`, `Secure`, `SameSite=Lax` cookie. Sessions expire after 8 hours and are deleted on logout |
| SQL injection | Parameterised queries only, all inside the repository layer |
| XSS | The client uses `textContent` only. A strict Content-Security-Policy allows same-origin scripts only |
| Cheating | Answers never reach the browser before submission. Time limit and single submit are enforced on the server |
| The AI reading other users' data | Tools take no user ID. The server always passes the logged-in user's ID itself |
| Bad data from outside | Every question is checked against a JSON Schema (Ajv) before the seed script inserts it; invalid records are rejected and reported |

## Data source

Questions come from the [Open Trivia Database](https://opentdb.com) (CC BY-SA 4.0): 8 categories × 3 difficulties × 25 questions, stored in `data/questions.json`.
- Each record must match [`data/schema/question.schema.json`](data/schema/question.schema.json) (JSON Schema draft 2020-12, Lecture 4). `src/dataValidation.js` checks it with Ajv.
- The first check found 32 records with stray spaces (for example `" Hola"`) and one truncated question. They were cleaned, and the seed script fixes rows already stored in an existing database in place, so re-seeding never duplicates questions.
- A 48-question sample and the labelled test set are exported as CSV in [`docs/submission/`](docs/submission/).
