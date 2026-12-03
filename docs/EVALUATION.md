# Evaluation report

This report checks each target in the proposal's evaluation plan. The raw output is in [`docs/evidence/`](evidence/). To reproduce it, run `npm test`, `npm run coverage`, `npm run load`, and `npm run seed`.

## Summary

| Target (from proposal) | Result | Status | Evidence |
|---|---|---|---|
| 100% of the 13 test cases pass | 13 / 13 pass | ✅ Met | [test-results.txt](evidence/test-results.txt) |
| At least 80% server line coverage | 89.6% of lines in `src/` (including the untested startup file `server.js`) | ✅ Met | [coverage.txt](evidence/coverage.txt) |
| Median response under 200 ms at 50 concurrent users | Median 19 ms; p99 87 ms; 0 errors in 32,520 requests | ✅ Met | [load-test.txt](evidence/load-test.txt) |
| At least 500 valid, non-duplicate questions seeded | 600 unique questions (8 categories × 3 difficulties × 25) | ✅ Met | `data/questions.json`; seed log |
| At least 4 of 5 classmates complete a quiz unaided | *Not yet run* | ⏳ Pending | Run the usability check below and record the results here |

## Test cases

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

## Performance test

`npm run load` starts the app with the full 600-question bank and logs in one test user. It then uses autocannon to send 50 concurrent connections for 15 seconds. Requests rotate across `GET /api/categories`, `GET /api/results`, `GET /api/stats` and `POST /api/quizzes`. The test machine and Node version are recorded in the evidence file.

**Limitation:** the client and server ran on the same machine, so there is no network latency in these numbers. A hosted deployment would add network time to every request.

## Usability check (to run before Dec 8)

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
