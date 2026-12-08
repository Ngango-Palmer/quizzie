# Submission samples: dataset and labelled test set

The project brief asks for a **dataset or database sample** and a **test set with labels**. These CSV files are small exports of the real data, so they can be opened in Excel or Google Sheets. They are UTF-8 (a few questions have characters like `µ` and `è`), so in Excel use Data > From Text/CSV and pick UTF-8 instead of double-clicking the file.

| File | Rows | What it is |
|---|---|---|
| `questions-sample.csv` | 48 | Question bank sample: the first 2 questions of every category and difficulty (8 × 3 × 2) |
| `coach-testset-labelled.csv` | 32 | The labelled test set for the AI Study Coach: prompt, tools that must be called, check type and expected answer |
| `demo-history.csv` | 5 | The evaluation user's fixed quiz history (5 attempts, 31 / 45 correct = 69%). The stats, mistakes and weakest-category labels in the test set are worked out from it |

**Notes on the columns**
- In `incorrect_answers`, `expected_tools` and most `expected` values, a list is joined with ` | `. An empty `expected_tools` means no tool is required (O02 to O04).
- `check_type` says how `scripts/eval-coach.js` grades the reply:
  - `contains_all`: the reply mentions every listed value.
  - `contains_any`: the reply mentions at least one of them.
  - `no_quiz_and_contains_any`: no quiz is offered, and the reply contains one of them. This is a plain text match, so O04's `no ` has a trailing space (hidden by the ` | ` join) to match the word "no" and not words that start with it, like "now".
  - `tool_args`: `start_quiz` is called with these arguments ("or" lists the allowed choices).
  - `mistake_reference` / `latest_mistake_answer`: checked against the demo user's real mistakes in the database.
- The database tables (data model) are in `src/schema.sql`.

## Where the full data lives
- `data/questions.json`: all 600 questions (8 categories × 3 difficulties × 25) from the [Open Trivia Database](https://opentdb.com), licensed CC BY-SA 4.0.
- `tests/eval/coach-testset.json`: the full test set. `npm run eval:check` checks its labels against the database.
- `scripts/demo-data.js`: the demo history (`DEMO_PLAN`).
- `data/eval/`: evaluation results (`coach-results.json`) and our hand review of the replies (`coach-review.csv`).

## Rebuilding these files
Do not edit the CSVs by hand. Change the source data, then run:

```bash
npm run export:samples
```

`scripts/export-samples.js` rewrites all three files. Format: RFC 4180 CSV in UTF-8, with a header row. Fields containing a comma, a double quote or a line break are wrapped in double quotes (inner quotes doubled).
