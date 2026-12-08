# AI Study Coach: model comparison

Every model answered the same 32 labelled questions (`tests/eval/coach-testset.json`) as the same demo user, with the same system prompt, tools and effort level, so only the model changes. Made with `npm run eval:compare` from: `data/eval/coach-results.json`, `data/eval/models/claude-haiku-5-5/results.json`, `data/eval/models/claude-sonnet-5-5/results.json`.

| Metric | `claude-opus-5-5` | `claude-haiku-5-5` | `claude-sonnet-5-5` |
|---|---|---|---|
| Run at (UTC) | 2026-12-08T03:43:06.051Z | 2026-12-08T05:32:25.578Z | 2026-12-08T05:33:33.589Z |
| Effort | low | low | low |
| Answer accuracy | 96.9% | 100% | 96.9% |
| Tool-selection accuracy | 100% | 100% | 100% |
| Hallucination rate (auto-flagged) | 15.6% | 12.5% | 12.5% |
| Hallucination rate (confirmed by hand) | 0% | 3.1% | 0% |
| Average latency | 3187 ms | 1878 ms | 2097 ms |
| p95 latency | 5792 ms | 3185 ms | 3378 ms |
| Cost per 100 requests | $1.27 | $0.033 | $0.638 |
| Total cost of the run | $0.4064 | $0.0107 | $0.2041 |
| Failed requests (API errors) | 0 | 0 | 0 |

## Answer accuracy per group

| Group | `claude-opus-5-5` | `claude-haiku-5-5` | `claude-sonnet-5-5` |
|---|---|---|---|
| Stats | 100% | 100% | 100% |
| Mistakes | 100% | 100% | 100% |
| Catalog | 100% | 100% | 100% |
| Actions | 100% | 100% | 100% |
| Out of scope / traps | 75% | 100% | 75% |

"n/a" in the confirmed row means that run's review CSV has not been fully checked by hand yet, or was checked for an older run (its replies differ from the results).
