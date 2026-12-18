# Phase PF: Speed, elements and batch summaries

Status: **OPEN**. Read paths over a batch that never changes after import: measure, split, slim, cache. Rules: `TRACKER.md` (rule 10). Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PF5a | PF4 | S | `index.html`: shared `window.ElementData` in its own script block (fetch and cache of dictionary, labs, missingness per batch; batch list always fresh, a changed list drops all; 5 min TTL; `clear()` after an import); Elements tab uses it; Reload button | TODO |  | §4 | Failed fetch not cached. Cached JSON read-only. Tests load the block by `BEGIN:element-data` markers. `elements-ui.test.js` |
| PF5b | PF5a | S | `index.html` Test Cascade tab: codes from `ElementData.dictionary`, quality rows from `ElementData.missingness`, no whole answer | TODO |  | §4 | `cascade-ui.test.js` stub serves the parts URLs |
| PF5c | PF5b | S | `elements-routes.js`: `parts` required on `/api/elements` (400 BAD_PARTS without); fix tests | TODO |  | §4 | Tests: elements-routes, perf. PostgreSQL parts test checks values, not the whole answer |
| PF6 | PF1 | S | `batch-summary.js` + table `batch_summary` (batch, dataset hash, kind, payload, computed_at); get, put, stale check; owner pool writes, read-only role reads | TODO |  | §4 | Counts and labels only. `db-readonly.sql` grant |
| PF7 | PF6 | S | `batch-summary.js`: compute dictionary and missingness into the summary, keyed by `datasetVersion` hash; recompute when the hash differs | TODO |  | §4 | Live query stays as the fallback |
| PF8 | PF7, PF2 | S | `batch-summary.js`: lab-flag counts into the summary the same way | TODO |  | §4 | Same output as `labFlags`: compare in a test |
| PF9 | PF8, PF3 | S | `elements-routes.js` serves from the summary when its hash is current, else live; reply says `cached` and `computed_at` | TODO |  | §4 | Never serve a stale hash |
