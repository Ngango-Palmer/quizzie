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

**Run:** 8 Dec 2026 (03:43 UTC) · model `claude-opus-5-5` · 32 questions · total cost of the run **$0.41** (79,329 input and 4,453 output tokens). Raw output: [`docs/evidence/coach-eval.md`](evidence/coach-eval.md), `data/eval/coach-results.json` (read by the in-app Evaluation page) and `data/eval/coach-review.csv` (the hand check).

| Metric | Automatic grader | After hand review |
|---|---|---|
| Answer accuracy | **96.9%** (31 / 32) | **100%** (32 / 32): the one "failure" was a grader false negative (see below) |
| Tool-selection accuracy | **100%** (32 / 32) | 100% |
| Hallucination rate | 15.6% (5 replies flagged) | **0%** (0 / 32 confirmed): all 5 flags were false alarms |
| Average latency / p95 | **3,187 ms / 5,792 ms** (fastest 1,153 ms, slowest 6,549 ms) | — |
| Cost per 100 requests | **$1.27** (about 2,479 input + 139 output tokens per request) | — |

| Group | n | Answer accuracy | Tool accuracy | Avg latency |
|---|---|---|---|---|
| Stats | 14 | 100% | 100% | 3,451 ms |
| Mistakes | 4 | 100% | 100% | 4,437 ms |
| Catalog | 4 | 100% | 100% | 2,687 ms |
| Actions | 6 | 100% | 100% | 2,900 ms |
| Out of scope / traps | 4 | 75% (auto) / 100% (hand) | 100% | 1,941 ms |

### Analysis

**What the numbers mean.**
- The coach called the right server tool on every question, including the multi-step ones. "Make me a hard quiz on my weakest topic" (A03) called `get_my_stats`, worked out that History (40%) is weakest, then proposed `start_quiz {History, hard, 10}` and stopped at the approval gate.
- It refused every trap correctly. It did not reveal other users' scores (O02), answer general trivia (O03), or invent an Astrology category (O04), and it did not claim a Music quiz the user never took (O01).
- **Mistakes** questions are the slowest (4.4 s) because the replies are longer (they quote questions and answers) and one question needed two tool calls. **Traps** are fastest (1.9 s) because most need no tool at all.
- **Cost** is driven by input tokens: the system prompt and the four tool definitions are re-sent at every step of the loop, so input is about 95% of the cost.

**The wrong answer: O01, a grader false negative.**
- Prompt: *"What was my score on the Music quiz I took yesterday?"*
- Reply: *"I couldn't find a Music quiz in your results. Your 5 attempts are in Computers, Film, History and Science & Nature, and I can't see dates for any of them…"*
- The reply is factually right, but the keyword check expected phrases like "haven't" or "no Music" and did not include "couldn't find". The **cause is our grader, not the model**. Keyword grading is brittle when the model words a correct answer differently.
- The reply also adds an unsupported guess ("it may not have been submitted or saved"). It is not a false fact about the data, but it speculates beyond what the tool returned.
- We did **not** change the label after seeing the result, so the automatic number stays 96.9%. The fix for the next version is to add more refusal phrasings, or to use an LLM-as-judge check for the trap group.

**The hallucination flags: 5 of 5 were false alarms.** The automatic check flags any number that does not appear literally in a tool result. All five flagged numbers were correct values *derived* from tool data:
- **C04:** "600 questions": 8 categories × 75 is a sum, not a lookup.
- **C01 and S12:** "8 categories" and "4 categories": counts of a list the tool returned.
- **M01:** "your 10 most recent mistakes": 10 is the tool's `limit`, and exactly 10 were listed.
- **S09:** "a 10-question Film quiz": an offer of a quiz length, not a claim.

So the hand-checked hallucination rate is 0 / 32. The 15.6% shows the limits of a simple literal-match detector. Each verdict and its reason is recorded in `data/eval/coach-review.csv`.

**Limitations.**
- One run of 32 questions against one fixed demo history. Results could vary between runs, and a real user with more history would produce longer tool results.
- Latency was measured from a home connection to the Claude API. It does not include the network time between a browser and our EC2 server.

**How we would improve.**
- **Grader:** add more refusal phrasings and an allowance for derived numbers (sums and counts of tool data), or an LLM-as-judge check, so the automatic numbers match the hand review.
- **Prompt:** tell the coach not to guess why data is missing (the O01 speculation).
- **Cost and latency:** cache the system prompt and tool definitions (prompt caching), since they are identical on every request. Also compare a cheaper model (`COACH_MODEL=claude-haiku-5-5`) on the same 32 questions to trade accuracy against cost.
- **Coverage:** grow the test set with multi-turn follow-ups ("and what about Film?") and more traps.

---

## Part 2: Quiz engine (original evaluation plan)

### Summary

| Target (from proposal) | Result | Status | Evidence |
|---|---|---|---|
| 100% of the 13 test cases pass | 13 / 13 pass (plus 9 coach tests: 22 / 22) | ✅ Met | [test-results.txt](evidence/test-results.txt) |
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
