# Evaluation report

This report has two parts:
1. **The AI Study Coach**, which is what the assignment's "evaluation with metrics" requirement asks for.
2. **The quiz engine** (tests, coverage, load), which was the original proposal's evaluation plan.

## Part 1: AI Study Coach

### Test set and labels
- **Size:** 32 labelled questions (`tests/eval/coach-testset.json`). The assignment's minimum is 30.

| Group | Questions | What it tests |
|---|---|---|
| Stats | 14 | Scores, averages, attempts, strongest and weakest topics, never-tried categories |
| Mistakes | 4 | Recent wrong answers and their correct answers |
| Catalog | 4 | Categories and question counts (one needs a sum: 600 questions in total) |
| Actions | 6 | Starting the right quiz: category, difficulty and count, including "my weakest topic" |
| Out of scope / traps | 4 | A quiz the user never took, other users' scores, general trivia, a category that doesn't exist |

- **Ground truth:** every question is asked as a demo user with a fixed history (`scripts/demo-data.js`): 5 attempts, 69% overall, Computers 85% (best 90%), Science & Nature 70%, Film 60%, History 40%.
- **Checking the labels:** `npm run eval:check` confirms that every expected value matches the real database. It makes no API calls.

### Metrics

| Metric | How it is computed |
|---|---|
| Answer accuracy | Replies that contain the labelled answer ÷ all questions. Numbers are matched as whole words, so "5" does not match "25". Action questions check the `start_quiz` arguments instead |
| Tool-selection accuracy | Replies where every expected tool was called successfully ÷ all questions |
| Hallucination rate | Replies containing a number or category that appears in no tool result, the prompt, or the user's real data ÷ all replies. This is flagged automatically, then **confirmed by hand** in `data/eval/coach-review.csv` |
| Latency | Average and p95 ms per coach request (server timer; also logged in `coach_logs`) |
| Cost per 100 requests | Token usage × price (claude-opus-5-5: $4 per million input tokens, $20 per million output tokens) × 100 ÷ number of questions |

### Results

> **Not run yet.** Run `npm run eval` with `ANTHROPIC_API_KEY` set in `.env`. It takes about 2 minutes and costs a few cents. Then copy the numbers from `docs/evidence/coach-eval.md` into this section. The in-app **Evaluation** page updates automatically from `data/eval/coach-results.json`.

| Metric | Result |
|---|---|
| Answer accuracy | _pending_ |
| Tool-selection accuracy | _pending_ |
| Hallucination rate | _pending_ (confirm by hand) |
| Average latency / p95 | _pending_ |
| Cost per 100 requests | _pending_ |

### Analysis (fill in after the run)
- **What the numbers mean.** Which groups are strongest and weakest, and why.
- **At least one wrong answer or hallucination.** Quote it, explain the cause (wrong tool, misread data, invented number), and say what you changed. The assignment requires this.
- **How we would improve.** For example:
  - a tighter system prompt for the weak groups
  - a dedicated `get_category_stats` tool
  - a second, cheaper model for comparison (`COACH_MODEL=claude-haiku-5-5`), trading cost against accuracy

---

## Part 2: Quiz engine (original evaluation plan)

### Summary

| Target (from proposal) | Result | Status | Evidence |
|---|---|---|---|
| 100% of the 13 test cases pass | 13 / 13 pass (plus 7 coach tests: 20 / 20) | ✅ Met | [test-results.txt](evidence/test-results.txt) |
| At least 80% server line coverage | 92.53% of lines in `src/` (including the untested startup file `server.js`) | ✅ Met | [coverage.txt](evidence/coverage.txt) |
| Median response under 200 ms at 50 concurrent users | Median 19 ms; p99 87 ms; 0 errors in 32,520 requests | ✅ Met | [load-test.txt](evidence/load-test.txt) |
| At least 500 valid, non-duplicate questions seeded | 600 unique questions (8 categories × 3 difficulties × 25) | ✅ Met | `data/questions.json`; seed log |
| At least 4 of 5 classmates complete a quiz unaided | *Not yet run* | ⏳ Pending | Run the usability check below and record the results here |

### Test cases

The tests run against an in-memory SQLite database loaded with 20 hand-written fixture questions whose answers are known (`tests/fixtures/questions.json`). A fake clock is injected into the app so that the time limit can be tested without waiting.

| ID | Case | Expected | Result |
|---|---|---|---|
| TC01 | Register | 201, session cookie set, only a bcrypt hash stored | ✅ |
| TC02 | Start quiz | 201, questions returned without correct answers | ✅ |
| TC03 | All-correct submit | 5/5, 100%, feedback for every question | ✅ |
| TC04 | Mixed right / wrong / blank submit | 2/5, 40%, blanks recorded as null | ✅ |
| TC05 | History and stats after 3 attempts | 3 results, newest first; overall 65%; Science average 80%, best 100% | ✅ |
| TC06 | Duplicate username (case-insensitive) | 409 | ✅ |
| TC07 | Wrong password | 401 (correct password then gives 200) | ✅ |
| TC08 | Invalid quiz input (count 3 or 21, bad difficulty, no category, too few questions, bad JSON) | 400 | ✅ |
| TC09 | Submit after the time limit (5 questions = 150 s, plus 5 s grace) | 409 | ✅ |
| TC10 | Double submit | 409 | ✅ |
| TC11 | Submit another user's quiz | 403, and that user's history is not visible | ✅ |
| TC12 | Logged-out access to protected routes, and the old cookie after logout | 401 | ✅ |
| TC13 | SQL injection payloads in login, register and category | 401 / 400, no login bypass, users table intact | ✅ |

### Performance test

`npm run load` starts the app with the full 600-question bank and logs in one test user. It then uses autocannon to send 50 concurrent connections for 15 seconds. Requests rotate across `GET /api/categories`, `GET /api/results`, `GET /api/stats` and `POST /api/quizzes`. The test machine and Node version are recorded in the evidence file.

**Limitation:** the client and server ran on the same machine, so there is no network latency in these numbers. A hosted deployment would add network time to every request.

### Usability check (to run before Dec 8)

1. Ask 5 classmates who haven't seen Quizzie before to complete these tasks without help:
   - create an account
   - start a 5-question quiz in any category
   - submit it
   - find their score on the History page
2. Record, for each person:
   - whether they completed it unaided (yes / no)
   - the time taken
   - any point where they hesitated
3. **Target:** at least 4 of 5 complete it unaided.

| Participant | Completed unaided? | Time | Notes |
|---|---|---|---|
| P1 | | | |
| P2 | | | |
| P3 | | | |
| P4 | | | |
| P5 | | | |
