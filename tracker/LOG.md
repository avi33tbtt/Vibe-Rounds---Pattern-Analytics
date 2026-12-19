# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C14 split | pushed direct | Tracker only: C14 (M) split into C14a list, b evidence card, c drill.js sampleRefs, d POST /api/discover/records, e drill-down UI (all S). Next: D4. |
| 2026-12-19 | C13 | pushed direct | Discover tab part 1: batch, kinds, scope, parameters, demo-value banner, targets, run, progress; result kept for C14. 8 UI tests. Next: C14 (M, split first). |
| 2026-12-19 | C12d | pushed direct | GET /api/runs, /api/runs/:id (stored record, no results); run.js listRuns; audit run.list, run.view. 4 tests, 2 old tests updated. C12 done. Next: C13. |
| 2026-12-19 | C12c | pushed direct | discover-routes.js POST /api/discover: params, targets, scope checked; busy map; job not awaited; 202 job_id, 429. In server.js. 6 fake-pool tests. Next: C12d. |
| 2026-12-19 | C12b | pushed direct | run-source.js outlierItems: value, interval, 8 buckets, ids stay in the job. Fake-pool tests incl. no-id; PostgreSQL not run. Next: C12c. |
| 2026-12-19 | C12a | pushed direct | run-source.js makeRunSource(db, batch): dictionary, pairCounts, seqCounts, temporal, rates; SELECT only, counts only. Selftest, 6 fake-pool tests; PostgreSQL part written, not run. Next: C12b. |
| 2026-12-19 | C12 split | pushed direct | Tracker only: C12 (M) split into C12a source for pair kinds, C12b outlier items, C12c POST /api/discover, C12d GET /api/runs (all S). Next: C12a. |
| 2026-12-19 | C11h | pushed direct | run.js runDiscovery job: start record, chunk per kind group, progress n of N, cancel, finishRun once with summed n_tests, masked result. Selftest, 7 tests. C11 done. Next: C12. |
| 2026-12-19 | C11g | pushed direct | run.js runAnomaly: unexpected (BH over tested), rare, outlier leads from one count pass; masked; always needs_investigation. Selftest, 6 planted tests. Next: C11h. |
| 2026-12-19 | C11f | pushed direct | run.js runTemporal, runRates (targets in opts): cell rules, BH q, rateStatus; masked hides totals, rates, p, q. Selftest, 6 planted tests. Next: C11g. |
| 2026-12-19 | C11e | pushed direct | run.js runSequence(source, params): order counts, cell rule, seqStats, BH q, seqStatus; masked hides share, ratio, p, q. Selftest, 5 planted tests. Next: C11f. |
| 2026-12-19 | C11d | pushed direct | run.js runAssociation(source, params): candidates, injected counts, cell rule, stats, BH q, status; masked, cancel, progress. Selftest, 6 planted tests. Next: C11e. |
