# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | O3 | pushed direct | Tracker only: O3 split into O3a (holds, reference matcher), O3b (prefixSpan, order), O3c (gap rules), O3d (cascadeTree, planted test). Next: O3a. |
| 2026-12-19 | O2d | pushed direct | O2d: miner-cascade.js buildSequences (chunked two passes, progress, cancel, no patient ids), 6 tests, PG-checked 1 vs 4 buckets. O2 done. Next: O3 (M, split first). |
| 2026-12-19 | O2c | pushed direct | O2c: miner-cascade.js sequenceRowsQuery (kept elements, one bucket) and rowsByPatient (ids dropped), 6 tests, PG-checked over 4 buckets. Next: O2d. |
| 2026-12-19 | O2b | pushed direct | O2b: miner-cascade.js distinct patients per element per bucket (SQL) and keepFrequent (min cell 5, support, eligibility), 6 tests, PG-checked over 4 buckets. Next: O2c. |
| 2026-12-19 | O2a | pushed direct | O2a: miner-cascade.js episodeSequence (episodes into ordered steps, same-time set, undated and coarse counted), 9 tests. Next: O2b. |
| 2026-12-19 | O2 | pushed direct | Tracker only: O2 split into O2a (episode steps per patient), O2b (frequent elements), O2c (rows per bucket), O2d (buildSequences, chunked). Next: O2a. |
| 2026-12-19 | O1b | pushed direct | O1b: SQL counts of the six outcomes of one pair (miner-seq.js), 6 tests, checked on PostgreSQL against followOutcome in 6 windows. Next: O2 (M, split first). |
| 2026-12-19 | O1 | pushed direct | O1 (windows, six follow-up outcomes, masked outcomeTable in miner-seq.js; SQL counts split to O1b). Also: Discover shows pairs n of N inside a group (was stuck at 1 of 3). 5 tests. Next: O1b. |
| 2026-12-19 | G4 | pushed direct | Revalidate tab: pick batch and patterns, job with progress, comparison of earlier and new run as saved, skipped list, Re-decide link to Review. 8 UI tests. Phase G done. Next: O1. |
| 2026-12-19 | G3 | pushed direct | Revalidation Required rule: a comparison keeps Human Verified only in an unbroken chain back to the verified run; live loader reads pa_revalidation. 2 tests, PostgreSQL checked. Next: G4. |
| 2026-12-19 | G2 | pushed direct | pa_revalidation (append-only) and POST /api/revalidate job: new evidence and comparison per version, skips listed, only pa_run/evidence/revalidation written. 6 tests, PostgreSQL smoke ok. Next: G3. |
| 2026-12-19 | G1d | pushed direct | revalidateVersion: recompute on the new batch, then classify; returns evidence, classification, reasons, delta; writes nothing; mask stays on. 6 tests. G1 done. Next: G2. |
