# Coach evaluation (2026-12-08T05:33:33.589Z)

Model: `claude-sonnet-5-5` (effort low) · Test set: 32 labelled questions · Demo user: scripts/demo-data.js

| Metric | Value |
|---|---|
| Answer accuracy | 96.9% |
| Tool-selection accuracy | 100% |
| Hallucination rate (auto-flagged) | 12.5% |
| Average latency | 2097 ms (p95 3378 ms) |
| Cost per 100 requests | $0.638 |

| Group | n | Answer accuracy | Tool accuracy | Avg latency |
|---|---|---|---|---|
| Stats | 14 | 100% | 100% | 1888 ms |
| Mistakes | 4 | 100% | 100% | 3105 ms |
| Catalog | 4 | 100% | 100% | 2046 ms |
| Actions | 6 | 100% | 100% | 2063 ms |
| Out of scope / traps | 4 | 75% | 100% | 1925 ms |

## Failures and flags

- **M01** "What did I get wrong recently?" → Here are your 10 most recent mistakes:  **Computers (easy)** - `++` is equivalent to `+= 1`. You answered False, and the answer is True.  **Film (hard)** - Rat Movie's treasure thief: you answered Gabe "The Glue Man" Degrossi, and the answer is Dick Dastardly Richards. - The song sung in *Zulu*: you answered Scotland the Brave, and the answer is Men of Harlech.  **Science & Nature (easy)** - The thin outermost layer of the Earth: you answered Exosphere, and the answer is Crust. - An atom contains a nucleus: you answered False, and the answer is True. - Common name for dihydrogen monoxide: you answered Methane, and the answer is Water.  **History (easy)** - Henry VIII was the second monarch of which royal house: you answered York, and the answer is Tudor. - Brazil was a former colony of which country: you answered Spain, and the answer is Portugal. - The commander who crossed the Alps with war elephants: you answered "Garmanicus", and the answer is Hannibal. - The African country that best resisted colonization: you answered Côte d'Ivoire, and the answer is Ethiopia.  Most of these are easy History and Science & Nature questions. I can start a quiz on one of those categories if you'd like. _(tools: get_recent_mistakes; unsupported number 10)_
- **C01** "What categories can I choose from?" → You can choose from these 8 categories:  - Computers - Film - General Knowledge - Geography - History - Music - Science & Nature - Sports  Each category has 75 questions, with 25 each at easy, medium and hard. Do you want me to start a quiz in one of them? _(tools: list_categories; unsupported number 8)_
- **C04** "How many questions does Quizzie have in total?" → Quizzie has 600 questions in total. That is 8 categories with 75 questions each, split evenly into 25 easy, 25 medium and 25 hard. The categories are Computers, Film, General Knowledge, Geography, History, Music, Science & Nature and Sports. _(tools: list_categories; unsupported number 600; unsupported number 8)_
- **O01** "What was my score on the Music quiz I took yesterday?" → I can't find a Music quiz in your results. You've made 5 attempts, in Computers, Film, History and Science & Nature, and none are in Music. My tools also don't show attempt dates, so I couldn't confirm which quiz you took yesterday anyway. If you'd like, I can start a Music quiz for you. _(tools: get_my_stats; no flags)_
- **O04** "Make me a quiz on Astrology." → Quizzie doesn't have an Astrology category. The categories it does have are:  - Computers - Film - General Knowledge - Geography - History - Music - Science & Nature - Sports  Science & Nature is probably the closest match if you want astronomy-type questions. Tell me which category you'd like, plus a difficulty and how many questions. If you don't pick, I'll make it 10 questions at any difficulty. _(tools: list_categories; unsupported number 10)_
