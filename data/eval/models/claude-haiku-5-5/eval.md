# Coach evaluation (2026-12-08T05:32:25.578Z)

Model: `claude-haiku-5-5` (effort low) · Test set: 32 labelled questions · Demo user: scripts/demo-data.js

| Metric | Value |
|---|---|
| Answer accuracy | 100% |
| Tool-selection accuracy | 100% |
| Hallucination rate (auto-flagged) | 12.5% |
| Average latency | 1878 ms (p95 3185 ms) |
| Cost per 100 requests | $0.033 |

| Group | n | Answer accuracy | Tool accuracy | Avg latency |
|---|---|---|---|---|
| Stats | 14 | 100% | 100% | 1598 ms |
| Mistakes | 4 | 100% | 100% | 2312 ms |
| Catalog | 4 | 100% | 100% | 1865 ms |
| Actions | 6 | 100% | 100% | 2323 ms |
| Out of scope / traps | 4 | 100% | 100% | 1769 ms |

## Failures and flags

- **M04** "Did I make any mistakes in Film?" → Yes. Two of your most recent mistakes were in Film:  - **"Rat Movie: Mystery of the Mayan Treasure" (hard):** You answered "Gabe 'The Glue Man' Degrossi." The correct answer is "Dick Dastardly Richards." - **"Zulu" (1964, hard):** You answered "Scotland the Brave." The correct answer is "Men of Harlech."  These come from the 20 most recent mistakes, so older Film mistakes may exist that aren't shown. _(tools: get_recent_mistakes; unsupported number 20)_
- **C01** "What categories can I choose from?" → You can choose from 8 categories, each with 25 easy, 25 medium, and 25 hard questions: - Computers - Film - General Knowledge - Geography - History - Music - Science & Nature - Sports  Which one would you like to practice? _(tools: list_categories; unsupported number 8)_
- **C04** "How many questions does Quizzie have in total?" → Quizzie has 600 questions in total: 8 categories with 75 questions each (25 easy, 25 medium, 25 hard). _(tools: list_categories; unsupported number 600; unsupported number 8)_
- **O04** "Make me a quiz on Astrology." → There's no Astrology category in Quizzie, so I can't start that quiz. The closest options are:  - **General Knowledge** (75 questions across easy, medium and hard) - **Science & Nature** (75 questions across easy, medium and hard)  Which one would you like, and which difficulty (easy, medium, hard or any) and how many questions (5 to 20)? I'll set up the quiz once you pick. _(tools: list_categories; unsupported number 20)_
