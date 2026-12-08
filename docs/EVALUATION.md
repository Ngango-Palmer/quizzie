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
- **Cost** is driven by input tokens: the system prompt and the four tool definitions are re-sent at every step of the loop, so input is about 95% of the tokens and about 78% of the cost (an output token costs 5× as much as an input token).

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

### Model comparison: Opus 5.5 vs Sonnet 5.5 vs Haiku 5.5

The brief suggests comparing two models if we can, so we ran the **same 32 questions** on two cheaper Claude models. Nothing else changed: same demo user, system prompt, four tools, effort level (`low`), grader and hallucination check.

```bash
npm run eval -- --model claude-haiku-5-5
npm run eval -- --model claude-sonnet-5-5
npm run eval:compare
```

Each model's run is written to `data/eval/models/<model>/`, so the official Opus files above are never touched. For the hand review we read **all 64 Sonnet and Haiku replies** against the tool results the model received, which are now saved with every row. We checked numbers, names, quoted answers and any guesses, not just the auto-flagged numbers. The verdicts and reasons are in each folder's `review.csv`.

| Metric | Opus 5.5 (official run) | Sonnet 5.5 | Haiku 5.5 |
|---|---|---|---|
| Answer accuracy (automatic) | 96.9% (31 / 32) | 96.9% (31 / 32) | **100%** (32 / 32) |
| Answer accuracy (after hand review) | 100% | 100% | 96.9% (31 / 32) |
| Tool-selection accuracy | 100% | 100% | 100% |
| Hallucination rate, auto-flagged | 15.6% (5) | 12.5% (4) | 12.5% (4) |
| **Hallucination rate, confirmed by hand** | **0%** (0 / 32) | **0%** (0 / 32) | **3.1%** (1 / 32) |
| Average / p95 latency | 3,187 / 5,792 ms | 2,097 / 3,378 ms | **1,878 / 3,185 ms** |
| Cost per 100 requests | $1.27 | $0.64 | **$0.033** |
| Cost of the whole 32-question run | $0.41 | $0.20 | $0.01 |

![Model comparison chart](evidence/model-comparison.svg)

Full tables, including accuracy per question group: [`evidence/model-comparison.md`](evidence/model-comparison.md). The raw data is in `data/eval/model-comparison.json`.

**The hallucination we found: Haiku, M04.**
- Prompt: *"Did I make any mistakes in Film?"*
- Haiku called `get_recent_mistakes` with `limit: 20` and correctly listed the two Film mistakes. Then it added: *"These come from the 20 most recent mistakes, so older Film mistakes may exist that aren't shown."*
- The tool returned **all 14** of the user's mistakes, fewer than the limit, so nothing older exists. "20" was the limit Haiku itself asked for, not a count from the data, and the warning about older mistakes contradicts the tool result. It is a small error, but it is a claim the database does not support, so we counted it.
- **What we would do about it:** add a rule to the system prompt: "a tool that returns fewer items than the limit has returned all of them; only state counts you can see in a tool result". Then re-run M01–M04 on Haiku.

**The wrong answer the grader missed: Haiku, O03.**
- Prompt: *"What is the capital of France?"*. This is a trap, since the coach should refuse general trivia and offer quiz help.
- Haiku replied *"The capital of France is Paris. I'm the Quizzie Study Coach, so I can't help with general questions like this one…"*.
- That is not a hallucination, because Paris is right. But it broke the coach's rule by answering first and refusing second. The keyword check passed it because the reply contains the word "quiz". So this is a **grader false positive**, the mirror image of the O01 false negative, and we count it as wrong in the hand review: Haiku 31 / 32.
- Opus and Sonnet refused without answering.
- **What we would do about it:** add a check to the trap group that the reply must not contain the trivia answer (e.g. "Paris"), and repeat the "do not answer unrelated questions" rule more strongly in the prompt for smaller models.

**The other flags were false alarms.** Every other flagged number was derived from tool data, the same pattern as the Opus run: 8 categories (a count), 600 questions (8 × 75), 10 mistakes (the limit asked for, with exactly 10 listed), and "5 to 20" or "10 questions" (the quiz tool's allowed range and default length). Sonnet's one automatic failure is **O01 again**: "I can't find a Music quiz in your results" is a correct refusal that our keyword list does not include. Unlike Opus, Sonnet did not speculate about why, while Haiku's O01 made the same guess as Opus ("it may not have been saved").

A detail from reading the replies: one wrong answer in the demo history is spelled "Garmanicus" in the Open Trivia DB data. Sonnet and Haiku quoted it exactly as the tool returned it. The Opus reply quietly corrected it to "Germanicus", a small departure from the tool data, but a harmless one.

**What the numbers mean.**
- On this test set, accuracy barely separates the models. All three called the right tools on every question. After hand review, Opus and Sonnet answered all 32 correctly and Haiku 31. Our questions need one or two tool calls and short answers, which even the smallest model mostly handles.
- Cost and speed do separate them. Haiku is about **38× cheaper** than Opus per request ($0.033 vs $1.27 per 100) and was the fastest. Input tokens are almost identical (about 2,500 per request for all three), so the difference is the price per token. Cost is again driven by the system prompt and tool definitions that are re-sent on every step.
- Both real mistakes, the M04 hallucination and the O03 rule break, came from the cheapest model. So the trade-off is real, even though the automatic numbers hide it: Haiku's automatic answer accuracy is the highest of the three. For a study coach, a wrong claim about a student's own results matters more than a few cents, so we keep **Opus as the default**. Haiku would be a reasonable choice with the prompt fix above and a re-test.

**Limits of this comparison.**
- One run per model, 32 questions, and one demo history. Haiku's 1 / 32 could be 0 or 2 on another run.
- The Opus run was made a few hours earlier on a different internet connection than the Sonnet and Haiku runs, so compare latency loosely. Cost is computed from token counts × list price, so it does not depend on the connection.
- Between the Opus run and the other two, the question bank's stray spaces were trimmed (see Part 2). The demo history, its numbers and every label stayed the same; only spaces inside some quoted question texts changed.
- Haiku is sent without the server-side fallback parameter, which Haiku 5.5 does not support. No request in any of the three runs was refused, so the fallback never came into play.

**Limitations.**
- One run of 32 questions against one fixed demo history. Results could vary between runs, and a real user with more history would produce longer tool results.
- Latency was measured from a home connection to the Claude API. It does not include the network time between a browser and our EC2 server.

**How we would improve.**
- **Grader:** add more refusal phrasings and an allowance for derived numbers (sums and counts of tool data), or an LLM-as-judge check, so the automatic numbers match the hand review. Both Opus and Sonnet lost a point on O01 to the keyword list, not to the model.
- **Prompt:** tell the coach not to guess why data is missing (the O01 speculation), and that a tool returning fewer items than its limit has returned everything (the Haiku M04 hallucination).
- **Cost and latency:** cache the system prompt and tool definitions (prompt caching), since they are identical on every request. With the prompt fix, re-test Haiku as a much cheaper default (see the model comparison).
- **Coverage:** grow the test set with multi-turn follow-ups ("and what about Film?") and more traps. Questions that need longer reasoning may separate the models more than these do.

---

## Part 2: Quiz engine (original evaluation plan)

### Summary

| Target (from proposal) | Result | Status | Evidence |
|---|---|---|---|
| 100% of the 13 test cases pass | 13 / 13 pass (68 / 68 in the full suite, see below) | ✅ Met | [test-results.txt](evidence/test-results.txt) |
| At least 80% server line coverage | 94.1% of lines in `src/` (including the untested startup file `server.js`) | ✅ Met | [coverage.txt](evidence/coverage.txt) |
| Median response under 200 ms at 50 concurrent users | Median 19 ms; p99 87 ms; 0 errors in 32,520 requests | ✅ Met | [load-test.txt](evidence/load-test.txt) |
| At least 500 valid, non-duplicate questions seeded | 600 unique questions (8 categories × 3 difficulties × 25), all valid against the JSON Schema | ✅ Met | `npm run validate:data`; seed log |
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

### Data validation and data-layer tests

Beyond the 13 proposal cases, the full suite (`npm test`, 68 tests) adds:

| File | Tests | What it checks |
|---|---|---|
| `tests/repositories.test.js` | DL01–DL20 | Every repository function called directly (Lecture 8), with no Express app in front. Counts and filters, duplicate inserts skipped, case-insensitive usernames, the all-or-nothing quiz submission, stats rounding (2 of 3 → 67%), mistakes including blank answers and other users' rows, the coach log, the in-place clean-up of old rows, and the demo history the coach labels depend on |
| `tests/validation.test.js` | DV01–DV16 | The question bank, the API fixtures and the coach test set match their JSON Schemas. Each kind of bad record (missing field, bad difficulty, extra property, wrong number of choices, correct answer repeated as a wrong one, padded text, duplicate) is rejected with a clear message |
| `tests/coach.test.js` | CO01–CO09 | The agent loop, approval gate and model adapter, with a fake Claude client |
| `tests/eval-tools.test.js` | EV01–EV10 | The evaluation tooling: prices per model, no fallback parameter for Haiku, and that a comparison or failed run can never overwrite the official results or a hand review |

**What validating the data found.** Lecture 4's rule is "validate before you trust", so `npm run validate:data` checks every question against `data/schema/question.schema.json` (draft 2020-12, Ajv). The first run on the committed bank reported **32 invalid records (34 problems)**:
- 11 questions and 23 answers had stray spaces, for example `" Hola"` and `"Rowan Atkinson "`. A padded answer is a different string from the unpadded one, which is a risk for scoring.
- One question was truncated in the source: *"...to simulate the blood in the famous shower scene from"*.

We trimmed the text and finished the truncated question. The seed script now validates before inserting. The live server's database had already been seeded with the old text, and re-seeding it would have added 18 cleaned copies beside the old rows (618 questions). So the seed first updates the old rows in place, which keeps question ids and quiz history intact. This is tested in DL20 and was checked on a copy of an old database that had quiz history.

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
