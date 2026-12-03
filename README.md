# Quizzie

An online quiz platform with instant server-side feedback. You pick a category, difficulty and number of questions, then answer against a timer. The **server** chooses the questions, keeps the time, scores your attempt and returns feedback for each question. It also keeps your history and averages per category.

**Live demo:** <https://quizzie-v5xf.onrender.com> (free hosting: the first load after a quiet period takes about a minute, and accounts reset when the server restarts).

ITEC 4020 A (Fall 2026), group project, team **PSJP**:

| Member | Role |
|---|---|
| Nziza Palmer Ngango | Backend: Express API, scoring logic, authentication |
| Saad Jamal | Frontend: HTML/CSS/JS client, async calls, results views |
| Jean Paul Fares | Data and testing: database, seed script, test suite, evaluation |

## Architecture

There are three tiers: the browser client talks to an Express REST API (JSON over HTTP), which reads and writes a SQLite database.

```
Browser (public/: HTML, CSS, JS with fetch + async/await)
   │  JSON over HTTP, session cookie (httpOnly, SameSite=Lax)
   ▼
Express API (src/)
   ├── auth.js      register / login / logout, bcrypt hashing, session check middleware
   ├── quizzes.js   categories, start quiz (no answers sent), submit + scoring + feedback
   ├── results.js   history and per-category stats
   └── db.js        SQLite access (better-sqlite3), parameterised queries only
   ▼
SQLite (data/quizzie.db): users, auth_sessions, questions, quiz_sessions, session_answers
```

**How a request flows:**
1. The client starts a quiz.
2. The server picks random questions, records the start time and the time limit (30 s per question), and returns the questions **without** their answers.
3. The user answers, and the client submits.
4. The server checks four things: is the user logged in, do they own this quiz, has it already been submitted, and is it within the time limit.
5. If all checks pass, the server scores the attempt, saves it in a single transaction, and returns per-question feedback.

## API

| Method | Route | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | — | Create an account. 201 on success; 409 if the username is taken; 400 for invalid input |
| POST | `/api/auth/login` | — | Log in. 200 on success; 401 for wrong credentials |
| POST | `/api/auth/logout` | — | End the session. Returns 204 |
| GET | `/api/auth/me` | ✓ | Current user |
| GET | `/api/categories` | ✓ | Categories with question counts per difficulty |
| POST | `/api/quizzes` | ✓ | Start a quiz. Body: `{ category, difficulty: easy\|medium\|hard\|any, count: 5–20 }`. Questions come back without answers |
| POST | `/api/quizzes/:id/submit` | ✓ | Body: `{ answers: [{ questionId, answer \| null }] }`. Returns score and feedback. 403 if the quiz isn't yours; 409 if already submitted or past the time limit |
| GET | `/api/results` | ✓ | Your submitted quizzes, newest first |
| GET | `/api/stats` | ✓ | Your overall average, plus attempts, average and best score per category |
| GET | `/api/health` | — | Liveness check and question count |

## Setup

Requirements: Node.js 20 or later, and npm.

```bash
npm install
cp .env.example .env         # optional; the defaults work
npm run seed:offline         # load the committed question bank (data/questions.json) into SQLite
npm start                    # http://localhost:3000
```

To refresh the question bank from Open Trivia DB, run `npm run seed`. This needs internet access and takes about 3 minutes because the API allows only one request every 5 seconds.

## Deploying to Render

`render.yaml` describes the service (Node, free plan):
- **Build command:** `npm ci`
- **Start command:** `npm run seed:offline && npm start`
- **Health check:** `/api/health`
- **Environment variables:** `NODE_ENV=production` (makes the session cookie `Secure` over HTTPS) and `NODE_VERSION=22`

In the Render dashboard, choose **New → Blueprint**, then pick this repository.

The free tier has no persistent disk. Each restart or redeploy reloads the question bank from `data/questions.json`, but **accounts and quiz history are reset**. The service also sleeps after about 15 minutes without traffic, and the first request after that takes about a minute.

## Testing and evaluation

```bash
npm test          # the 13 evaluation test cases (in-memory database + 20 hand-written fixture questions)
npm run coverage  # same tests with a server line-coverage report (text + coverage/index.html)
npm run load      # 50 concurrent users for 15 s; writes docs/evidence/load-test.txt
```

Results and how each target from the proposal was checked are in [docs/EVALUATION.md](docs/EVALUATION.md).

## Security measures

| Threat | Mitigation |
|---|---|
| Stolen passwords | Only bcrypt hashes are stored, never plain-text passwords |
| Session theft through scripts | Opaque random session token in an `httpOnly`, `SameSite=Lax` cookie (also `Secure` in production). Sessions expire after 8 hours and are deleted on logout |
| SQL injection | Every query is parameterised. Usernames are restricted to `[A-Za-z0-9_]{3,30}` |
| XSS | The client inserts all server text with `textContent`, never `innerHTML`. A strict Content-Security-Policy allows scripts from the same origin only |
| Cheating | Answers never reach the browser before submission. The server enforces the time limit and allows only one submission per quiz |
| Malformed input | JSON body size limit of 50 KB. All inputs are validated, with 400 responses that explain the problem |

## Data source

Questions come from the [Open Trivia Database](https://opentdb.com) (CC BY-SA 4.0) across 8 categories and 3 difficulties. They're stored in `data/questions.json` so the app works offline. Team-written explanations can be added to the `explanation` field of any question. The seed script keeps existing explanations when it refreshes.
