# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | E3 split | pushed direct | Tracker only: E3 (M) split into E3a settings, E3b disclaimer, E3c preview, E3d wire helper, E3e send, E3f result card (all S). Next: E3a. |
| 2026-12-19 | E2d | pushed direct | POST ai-result: needs this session's preview hash; checkOutput; ok or error row appended; flags returned; ids-only audit. 5 tests. Next: E3 (M, split first). |
| 2026-12-19 | E2c | pushed direct | ai-review-routes.js: POST ai-preview; switch and PDISC-1 checks, E1 request from latest run, hash stored per session, ids-only audit. 7 tests. Next: E2d. |
| 2026-12-19 | E2b | pushed direct | ai-review-gate.js: switch (default off), PDISC-1 acceptance per session, single-use preview hash bound to session, pattern, version, run. 7 tests. Next: E2c. |
| 2026-12-19 | E2a | pushed direct | ai-review.js: append-only pa_review_ai pinned to current version and latest run; ok or error rows; loader. Selftest, 5 tests (PG skipped). Next: E2b. |
| 2026-12-19 | E2 split | zip (push blocked) | Tracker only: E2 (M) split into E2a table, E2b gate, E2c preview route, E2d result route (all S). Next: E2a. |
| 2026-12-19 | E1 | zip (push blocked) | ai-review-schema.js: aggregate-only input builder, reply checker (shape, codes in input, causal and citation flags), schema, instructions. Selftest, 7 tests. Next: E2 (M, split first). |
| 2026-12-19 | F5 | zip (push blocked) | status-vocabulary.test.js: Human Verified only in registry.js and the PD-8 note; needs reviewer, real time, version, run id. registry whole() tightened. 6 tests. Phase F done. Next: E1. |
| 2026-12-19 | F4 | zip (push blocked) | Review tab: timeline of human and AI reviews, newest first, no edit controls; PD-8 not-a-regulatory-approval line. D6 calls ReviewTimeline.show. 7 tests. Next: F5. |
| 2026-12-19 | F3c | zip (push blocked) | Review tab: AI assessment panel, labelled advisory, apart from the form; stored review, no-review and error states; never fills the decision. 6 tests. Next: F4. |
| 2026-12-19 | F3b | zip (push blocked) | Review form: evidence summary (ids, run time, counts, limitations, empty state) from a pattern object; pins the ids, never the decision. 7 tests. Next: F3c. |
| 2026-12-19 | F3a | zip (push blocked) | Review tab: human review form (ids, decision, limitations tick, note) posts to the F2 route; result and error lines; textContent only. 8 tests. Next: F3b. |
