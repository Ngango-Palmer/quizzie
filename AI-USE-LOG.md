# AI use log

The proposal committed the team to logging any AI coding help: the tool, the task, and how the output was checked. This file is that log.

| Date | Tool | Task | How the output was checked |
|---|---|---|---|
| 2026-12-03 | Claude (Anthropic), coding assistant | Generated the initial project scaffold from the team's proposal. This covered the Express API (auth, quizzes, scoring, results and stats), the SQLite schema, the Open Trivia DB seed script, the browser client, the 13 test cases, the load-test script, and the README and evaluation report. | `npm test`: 13 / 13 pass. `npm run coverage`: 89.6% of lines. `npm run load`: median 19 ms at 50 users. A manual walkthrough in the browser covered register → setup → timed quiz → feedback → history. The seed was run against the live Open Trivia DB API (600 questions). |

## Review checklist for the team

Each member should complete this before submission, so everyone can explain the code at the presentation:

- [ ] **Palmer (backend):** read `src/auth.js`, `src/quizzes.js` and `src/results.js`. Be able to explain:
  - the session cookie
  - the four checks on submit (logged in, owner, already submitted, time limit)
  - why answers never reach the browser before submission
- [ ] **Saad (frontend):** read `public/app.js`. Be able to explain:
  - how hash routing works
  - how `fetch` with `async`/`await` is used
  - why only `textContent` is used to display server text (XSS)
  - that the timer is display-only and the server enforces the real limit
- [ ] **Jean Paul (data and testing):** read `scripts/seed.js`, `tests/api.test.js` and `scripts/loadtest.js`. Run the usability check and fill in `docs/EVALUATION.md`.
- [ ] Add any further AI use to the table above as it happens.
