# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | O4d | pushed direct | O4d: runCascade strata per tested cascade (source.cascadeStrata), disagreeing strata listed, unmasked small counts refused; real age-confounder test, 4 tests. Next: O4e. |
| 2026-12-19 | O4c | pushed direct | O4c: runCascade crude table per tested cascade, BH q over the tested m, status from q_max and OR interval, masked; progress shapes fixed. 14 tests. Next: O4d. |
| 2026-12-19 | O4b | pushed direct | O4b: run.js runCascade (sequences, prefixSpan, cascadeTree, cell rule, test count, masked, cancel), planted test, 9 tests. Next: O4c. |
| 2026-12-19 | O4a | pushed direct | O4a: run.js cascade kind (demo values, optional gaps, refused typos), runDiscovery refuses a kind with no runner, 5 tests; miners read the names. Next: O4b. |
| 2026-12-19 | O4 | pushed direct | Tracker only: O4 split into O4a (cascade params), O4b (mine and count tests), O4c (crude table, FDR), O4d (strata), O4e (runDiscovery wiring). Next: O4a. |
| 2026-12-19 | O3d | pushed direct | O3d: miner-cascade.js cascadeTree (parent links, branching, maximal cascades, max_patterns and truncated, masked counts), planted test, 6 tests. O3 done. Next: O4. |
| 2026-12-19 | O3c | pushed direct | O3c: miner-cascade.js prefixSpan min_gap_days and max_gap_days (every end position kept), equals holds patient by patient, 8 tests. Next: O3d. |
| 2026-12-19 | O3b | pushed direct | O3b: miner-cascade.js prefixSpan (distinct patients, min 5, max_length, pruning, repeats), 8 tests incl. exhaustive check against holds. Next: O3c. |
| 2026-12-19 | O3a | pushed direct | O3a: miner-cascade.js holds and endPositions, the reference matcher (order, min and max gap, every end position tracked), 5 tests. Next: O3b. |
| 2026-12-19 | O3 | pushed direct | Tracker only: O3 split into O3a (holds, reference matcher), O3b (prefixSpan, order), O3c (gap rules), O3d (cascadeTree, planted test). Next: O3a. |
| 2026-12-19 | O2d | pushed direct | O2d: miner-cascade.js buildSequences (chunked two passes, progress, cancel, no patient ids), 6 tests, PG-checked 1 vs 4 buckets. O2 done. Next: O3 (M, split first). |
