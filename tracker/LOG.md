# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | E2 split | zip (push blocked) | Tracker only: E2 (M) split into E2a table, E2b gate, E2c preview route, E2d result route (all S). Next: E2a. |
| 2026-12-19 | E1 | zip (push blocked) | ai-review-schema.js: aggregate-only input builder, reply checker (shape, codes in input, causal and citation flags), schema, instructions. Selftest, 7 tests. Next: E2 (M, split first). |
| 2026-12-19 | F5 | zip (push blocked) | status-vocabulary.test.js: Human Verified only in registry.js and the PD-8 note; needs reviewer, real time, version, run id. registry whole() tightened. 6 tests. Phase F done. Next: E1. |
| 2026-12-19 | F4 | zip (push blocked) | Review tab: timeline of human and AI reviews, newest first, no edit controls; PD-8 not-a-regulatory-approval line. D6 calls ReviewTimeline.show. 7 tests. Next: F5. |
| 2026-12-19 | F3c | zip (push blocked) | Review tab: AI assessment panel, labelled advisory, apart from the form; stored review, no-review and error states; never fills the decision. 6 tests. Next: F4. |
| 2026-12-19 | F3b | zip (push blocked) | Review form: evidence summary (ids, run time, counts, limitations, empty state) from a pattern object; pins the ids, never the decision. 7 tests. Next: F3c. |
| 2026-12-19 | F3a | zip (push blocked) | Review tab: human review form (ids, decision, limitations tick, note) posts to the F2 route; result and error lines; textContent only. 8 tests. Next: F3b. |
| 2026-12-18 | F3 split | pushed direct | Tracker only: F3 (M) split into F3a form shell, F3b evidence summary, F3c AI panel (all S); F4 now needs F3c. Next: F3a. |
| 2026-12-18 | F2 | pushed direct | human-review-routes.js: POST /api/patterns/:id/human-review, reviewer from sign-in, errors 400/403/404/409, audit ids only. 5 tests. Next: F3 (M, split first). |
| 2026-12-18 | F1 | pushed direct | human-review.js: pa_review_human append-only, pinned to version and run; verify needs tick; second-reviewer rule; humanReviews loader. 8 tests, PG ok. Next: F2. |
| 2026-12-18 | N11, unlock all | pushed direct | flagship-e2e.test.js: A and B answer, strata, report, rerun compare; PostgreSQL passes. All phases unlocked. Next: F1. |
| 2026-12-18 | N10 | pushed direct | POST /api/cascade/rerun/start: saved definition on a second batch as a job; both results kept; direction and size compared. Next: none eligible (N11 needs C15). |
