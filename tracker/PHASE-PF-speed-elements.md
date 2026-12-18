# Phase PF: Speed, elements and batch summaries

Status: **OPEN**. Read paths over a batch that never changes after import: measure, split, slim, cache. Rules: `TRACKER.md` (rule 10). Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PF1 |  | S | `perf.js` `timed(name, fn)`: logs name and milliseconds only, adds a `Server-Timing` header; used in `elements-routes.js` for each query | TODO |  | §4 | First: numbers before changes. No record values in logs |
| PF2 |  | S | `cce-flags.js`: the lab query selects only the JSON fields flagOf uses (range, interpretation, category, component), not the whole resource | TODO |  | §4 | Same flags as before: test against current output |
| PF3 | PF1 | S | `elements-routes.js` + `security.js`: `/api/elements` returns the dictionary only; new `/api/elements/labs` and `/api/elements/missingness` | TODO |  | §4 | Permission and audit as for elements. Old fields keep their names |
| PF4 | PF3 | S | `index.html` Elements tab: table shows at once, flag and missingness parts fill in with a "calculating" note and an error note each | TODO |  | §4 | One UI section |
| PF5 | PF4 | S | `index.html`: one dictionary fetch per batch shared by the Elements and Test Cascade tabs; no reload on every tab click; reload button | TODO |  | §4 | Drop the cache when the batch list changes |
| PF6 | PF1 | S | `batch-summary.js` + table `batch_summary` (batch, dataset hash, kind, payload, computed_at); get, put, stale check; owner pool writes, read-only role reads | TODO |  | §4 | Counts and labels only. `db-readonly.sql` grant |
| PF7 | PF6 | S | `batch-summary.js`: compute dictionary and missingness into the summary, keyed by `datasetVersion` hash; recompute when the hash differs | TODO |  | §4 | Live query stays as the fallback |
| PF8 | PF7, PF2 | S | `batch-summary.js`: lab-flag counts into the summary the same way | TODO |  | §4 | Same output as `labFlags`: compare in a test |
| PF9 | PF8, PF3 | S | `elements-routes.js` serves from the summary when its hash is current, else live; reply says `cached` and `computed_at` | TODO |  | §4 | Never serve a stale hash |
