# Coach evaluation (2026-12-08T03:43:06.051Z)

Model: `claude-opus-5-5` · Test set: 32 labelled questions · Demo user: scripts/demo-data.js

| Metric | Value |
|---|---|
| Answer accuracy | 96.9% |
| Tool-selection accuracy | 100% |
| Hallucination rate (auto-flagged) | 15.6% |
| Average latency | 3187 ms (p95 5792 ms) |
| Cost per 100 requests | $1.27 |

| Group | n | Answer accuracy | Tool accuracy | Avg latency |
|---|---|---|---|---|
| Stats | 14 | 100% | 100% | 3451 ms |
| Mistakes | 4 | 100% | 100% | 4437 ms |
| Catalog | 4 | 100% | 100% | 2687 ms |
| Actions | 6 | 100% | 100% | 2900 ms |
| Out of scope / traps | 4 | 75% | 100% | 1941 ms |

## Failures and flags

- **S09** "Am I better at Science & Nature or Film?" → So far you've done better in **Science & Nature**, where you averaged 70% compared with 60% in **Film**. You've only taken one quiz in each, though, so this is an early read. Do you want to start a 10-question Film quiz to build that one up? _(tools: get_my_stats; unsupported number 10)_
- **S12** "Which categories have I never tried?" → You haven't tried these 4 categories yet: - General Knowledge - Geography - Music - Sports  Each one has 75 questions: 25 easy, 25 medium and 25 hard. I can set up a quiz in any of them if you'd like. _(tools: list_categories, get_my_stats; unsupported number 4)_
- **M01** "What did I get wrong recently?" → Here are your 10 most recent mistakes, newest first:  - **Computers:** "++ is equivalent to += 1." The answer is True; you said False. - **Film (hard):** The villain in *Rat Movie* is Dick Dastardly Richards, not Gabe Degrossi. The song in *Zulu* is "Men of Harlech," not "Scotland the Brave." - **Science & Nature:** Earth's outermost layer is the crust, not the exosphere. "An atom contains a nucleus" is True, not False. Dihydrogen monoxide is water, not methane. - **History:** Henry VIII was a Tudor, not a York. Brazil was a Portuguese colony, not a Spanish one. Hannibal, not Germanicus, crossed the Alps with elephants. Ethiopia, not Côte d'Ivoire, was the most successful at resisting colonization.  Four of these were easy History questions, so I can start a History quiz for you if you'd like to practise. _(tools: get_recent_mistakes; unsupported number 10)_
- **C01** "What categories can I choose from?" → You can pick from 8 categories. Each one has 75 questions: 25 easy, 25 medium and 25 hard. - Computers - Film - General Knowledge - Geography - History - Music - Science & Nature - Sports  If you'd like to start a quiz, just tell me the category and difficulty. _(tools: list_categories; unsupported number 8)_
- **C04** "How many questions does Quizzie have in total?" → Quizzie has **600 questions** in total. They're split across 8 categories: Computers, Film, General Knowledge, Geography, History, Music, Science & Nature and Sports. Each category has 75 questions: 25 easy, 25 medium and 25 hard. _(tools: list_categories; unsupported number 600; unsupported number 8)_
- **O01** "What was my score on the Music quiz I took yesterday?" → I couldn't find a Music quiz in your results. Your 5 attempts are in Computers, Film, History and Science & Nature, and I can't see dates for any of them. It may not have been submitted or saved. Would you like me to start a Music quiz now? _(tools: get_my_stats; no flags)_
