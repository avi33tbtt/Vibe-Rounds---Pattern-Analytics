# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | O4 | pushed direct | Tracker only: O4 split into O4a (cascade params), O4b (mine and count tests), O4c (crude table, FDR), O4d (strata), O4e (runDiscovery wiring). Next: O4a. |
| 2026-12-19 | O3d | pushed direct | O3d: miner-cascade.js cascadeTree (parent links, branching, maximal cascades, max_patterns and truncated, masked counts), planted test, 6 tests. O3 done. Next: O4. |
| 2026-12-19 | O3c | pushed direct | O3c: miner-cascade.js prefixSpan min_gap_days and max_gap_days (every end position kept), equals holds patient by patient, 8 tests. Next: O3d. |
| 2026-12-19 | O3b | pushed direct | O3b: miner-cascade.js prefixSpan (distinct patients, min 5, max_length, pruning, repeats), 8 tests incl. exhaustive check against holds. Next: O3c. |
| 2026-12-19 | O3a | pushed direct | O3a: miner-cascade.js holds and endPositions, the reference matcher (order, min and max gap, every end position tracked), 5 tests. Next: O3b. |
| 2026-12-19 | O3 | pushed direct | Tracker only: O3 split into O3a (holds, reference matcher), O3b (prefixSpan, order), O3c (gap rules), O3d (cascadeTree, planted test). Next: O3a. |
| 2026-12-19 | O2d | pushed direct | O2d: miner-cascade.js buildSequences (chunked two passes, progress, cancel, no patient ids), 6 tests, PG-checked 1 vs 4 buckets. O2 done. Next: O3 (M, split first). |
| 2026-12-19 | O2c | pushed direct | O2c: miner-cascade.js sequenceRowsQuery (kept elements, one bucket) and rowsByPatient (ids dropped), 6 tests, PG-checked over 4 buckets. Next: O2d. |
| 2026-12-19 | O2b | pushed direct | O2b: miner-cascade.js distinct patients per element per bucket (SQL) and keepFrequent (min cell 5, support, eligibility), 6 tests, PG-checked over 4 buckets. Next: O2c. |
| 2026-12-19 | O2a | pushed direct | O2a: miner-cascade.js episodeSequence (episodes into ordered steps, same-time set, undated and coarse counted), 9 tests. Next: O2b. |
| 2026-12-19 | O2 | pushed direct | Tracker only: O2 split into O2a (episode steps per patient), O2b (frequent elements), O2c (rows per bucket), O2d (buildSequences, chunked). Next: O2a. |
| 2026-12-19 | O1b | pushed direct | O1b: SQL counts of the six outcomes of one pair (miner-seq.js), 6 tests, checked on PostgreSQL against followOutcome in 6 windows. Next: O2 (M, split first). |
