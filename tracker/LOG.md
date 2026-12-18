# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | N10 | pushed direct | POST /api/cascade/rerun/start: saved definition on a second batch as a job; both results kept; direction and size compared. Next: none eligible (N11 needs C15). |
| 2026-12-18 | fix | pushed direct | cascade-strata.js: a stratum with an empty 2x2 table has no odds ratio; direction() returned a TypeError (found by the error log). Now not assessable. Test added. |
| 2026-12-18 | N9b | pushed direct | POST /api/cascade/report/start: report HTML as a job (patients:run, audit cascade.report.start), counts only. Next: N10. |
| 2026-12-18 | PJ12e | pushed direct | Save as Draft button + optional title on Test Cascade; runs watchJob on /save/start, shows saved id, off after a save. 5 new UI tests pass. Phase PJ done. Next: N9b (as a job). |
| 2026-12-18 | PJ12d | pushed direct | POST /api/cascade/save/start: job reruns the test, then saveDraft (owner pool, session user). Sync save and route() removed; allowlist empty. Audit has no pattern id now. Next: PJ12e. |
| 2026-12-18 | PJ12c | pushed direct | Examples button runs watchJob on /examples/start (progress, Cancel, dropped on field change); sync /api/cascade/examples and its rules removed; tests moved to the job. Next: PJ12d. |
| 2026-12-18 | PJ12b | pushed direct | POST /api/cascade/examples/start: examples as a bucketed job (admin only, audit counts-free). Sync /examples kept until PJ12c; PJ12c now removes it, PJ12d needs PJ12c. Next: PJ12c. |
| 2026-12-18 | N13, N14 | pushed direct | Units per numeric code in labs answer and lab_flags summary (counts, <5 hidden); Test Cascade Unit box suggests them, notes mixed units. 8 new tests pass. Old stored summaries lack units. Next: PJ12b. |
| 2026-12-18 | PJ12a | pushed direct | Sync /api/cascade/test removed; permission and audit rules for /test/start only; tests read the answer via the job (injected user: AUTH_DISABLED sets none). 46 tests pass. Next: PJ12b. |
| 2026-12-18 | N13, N14 (plan) | pushed direct | Tracker-only: unit suggestions on Test Cascade: N13 units per lab code in the lab_flags summary, N14 Unit box suggestions. After PJ12e. Next: PJ12a. |
| 2026-12-18 | PJ12 (split) | pushed direct | Tracker-only: PJ12 was M, split into PJ12a to PJ12e (drop sync test route, examples as job + UI, save as job + UI); allowlist now names PJ12d. Next: PJ12a. |
