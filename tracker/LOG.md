# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C12 split | pushed direct | Tracker only: C12 (M) split into C12a source for pair kinds, C12b outlier items, C12c POST /api/discover, C12d GET /api/runs (all S). Next: C12a. |
| 2026-12-19 | C11h | pushed direct | run.js runDiscovery job: start record, chunk per kind group, progress n of N, cancel, finishRun once with summed n_tests, masked result. Selftest, 7 tests. C11 done. Next: C12. |
| 2026-12-19 | C11g | pushed direct | run.js runAnomaly: unexpected (BH over tested), rare, outlier leads from one count pass; masked; always needs_investigation. Selftest, 6 planted tests. Next: C11h. |
| 2026-12-19 | C11f | pushed direct | run.js runTemporal, runRates (targets in opts): cell rules, BH q, rateStatus; masked hides totals, rates, p, q. Selftest, 6 planted tests. Next: C11g. |
| 2026-12-19 | C11e | pushed direct | run.js runSequence(source, params): order counts, cell rule, seqStats, BH q, seqStatus; masked hides share, ratio, p, q. Selftest, 5 planted tests. Next: C11f. |
| 2026-12-19 | C11d | pushed direct | run.js runAssociation(source, params): candidates, injected counts, cell rule, stats, BH q, status; masked, cancel, progress. Selftest, 6 planted tests. Next: C11e. |
| 2026-12-19 | C11c | pushed direct | run.js startRun (dataset version per batch, heavy, for the job), finishRun (once), getRun. Fake-pool tests; PostgreSQL 16 test passed. Next: C11d. |
| 2026-12-19 | C11b | pushed direct | run.js: DEMO_PARAMS for 7 kinds, readRunParams (typos, ranges, min cell 5 refused, demo_values, changed); every miner accepts the result. Selftest, 7 tests. Next: C11c. |
| 2026-12-19 | C11a | pushed direct | run-schema.js: pa_run (insert, one finishing update, no delete), pa_evidence.run_id FK, step in server.js. Selftest, 3 tests; PostgreSQL 16 part run and passed. Next: C11b. |
| 2026-12-19 | C11 split | pushed direct | Tracker only: C11 (M) split into C11a schema, b params, c run record, d association, e sequence, f temporal and rates, g anomaly, h job (all S). Next: C11a. |
| 2026-12-19 | C10 | pushed direct | patientOutliers: value and interval outliers on median/MAD; no_spread and min_n guards; masked view counts only, owner detail. 8 tests. Next: C11 (M, split). |
| 2026-12-19 | C9e | pushed direct | Planted test: DM2/HbA1c has cells of 4 so PD-10 keeps it untested (residual 6/sqrt10 hand-checked); control not listed; 3 never-together; cap; masking. 7 tests. C9 done. Next: C10. |
