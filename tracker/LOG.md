# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | O6c | pushed direct | O6c: miner-numeric.js numericQuery (aggregates only, ranks and corr in SQL), numericSummaryOf, numeric; 5 tests, SQL run on PostgreSQL 16. Next: O6d. |
| 2026-12-19 | O6b | pushed direct | Tracker only: O6b split into O6c (SQL aggregate), O6d (run.js numeric kind), O6e (run-source and runDiscovery group), O6f (routes and Discover tab). Next: O6c. |
| 2026-12-19 | O6b | pushed direct | Tracker only: O6b split into O6b1 (SQL aggregate), O6b2 (run.js numeric kind), O6b3 (run-source and runDiscovery group), O6b4 (routes and Discover tab). Next: O6b1. |
| 2026-12-19 | O6 | pushed direct | O6: miner-numeric.js (Pearson, Spearman on within-patient changes, units checked, cell rule and mask), 7 tests; SQL and run wiring split to O6b. Next: O6b. |
| 2026-12-19 | O5d | pushed direct | O5d: Discover tab cascade kind (demo values, mode select, optional gaps, summary line of counts), 4 UI tests, discover-ui tests 2 and 8 green again. Next: O6. |
| 2026-12-19 | O5c | pushed direct | O5c: discover-routes.js cascade kind (mode, no targets, groups refused for cascade-only), records NO_DRILLDOWN for cascade, 7 route tests. Next: O5d. |
| 2026-12-19 | O5b | pushed direct | O5b: run.js cascade mode param (demo mixed, in changed), resources to source.sequences, mode in result and stored params, 7 tests. Next: O5c. |
| 2026-12-19 | O5a | pushed direct | O5a: miner-cascade.js modeResources and resources filter in both queries and buildSequences (one list, n unchanged), 7 tests. Next: O5b. |
| 2026-12-19 | O5 | pushed direct | Tracker only: O5 split into O5a (resources filter, modeResources), O5b (cascade mode param), O5c (discover routes), O5d (Discover tab). Next: O5a. |
| 2026-12-19 | O4e | pushed direct | O4e: runDiscovery cascade group (progress, cancel, masked result, tests in n_tests), run-source cascade methods, min_gap_days refused, 7 tests. O4 done. Next: O5. |
| 2026-12-19 | O4d | pushed direct | O4d: runCascade strata per tested cascade (source.cascadeStrata), disagreeing strata listed, unmasked small counts refused; real age-confounder test, 4 tests. Next: O4e. |
