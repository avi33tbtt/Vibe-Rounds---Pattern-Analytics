# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | O2 | pushed direct | Tracker only: O2 split into O2a (episode steps per patient), O2b (frequent elements), O2c (rows per bucket), O2d (buildSequences, chunked). Next: O2a. |
| 2026-12-19 | O1b | pushed direct | O1b: SQL counts of the six outcomes of one pair (miner-seq.js), 6 tests, checked on PostgreSQL against followOutcome in 6 windows. Next: O2 (M, split first). |
| 2026-12-19 | O1 | pushed direct | O1 (windows, six follow-up outcomes, masked outcomeTable in miner-seq.js; SQL counts split to O1b). Also: Discover shows pairs n of N inside a group (was stuck at 1 of 3). 5 tests. Next: O1b. |
| 2026-12-19 | G4 | pushed direct | Revalidate tab: pick batch and patterns, job with progress, comparison of earlier and new run as saved, skipped list, Re-decide link to Review. 8 UI tests. Phase G done. Next: O1. |
| 2026-12-19 | G3 | pushed direct | Revalidation Required rule: a comparison keeps Human Verified only in an unbroken chain back to the verified run; live loader reads pa_revalidation. 2 tests, PostgreSQL checked. Next: G4. |
| 2026-12-19 | G2 | pushed direct | pa_revalidation (append-only) and POST /api/revalidate job: new evidence and comparison per version, skips listed, only pa_run/evidence/revalidation written. 6 tests, PostgreSQL smoke ok. Next: G3. |
| 2026-12-19 | G1d | pushed direct | revalidateVersion: recompute on the new batch, then classify; returns evidence, classification, reasons, delta; writes nothing; mask stays on. 6 tests. G1 done. Next: G2. |
| 2026-12-19 | D5 split | pushed direct | Tracker only: D5 (M) split into D5a registry accepts pair kinds, b draftOf builder, c Save as Draft, d save all that pass (all S). Next: D5a. |
| 2026-12-19 | G1c | pushed direct | revalidate.js recompute for anomaly pair and temporal: needs_investigation, not_listed or insufficient_data, masked, no raw cells. classify does not judge these words yet (owner to decide). 4 tests. Next: G1d. |
| 2026-12-19 | G1b | pushed direct | revalidate.js recompute for association and two-step sequence: evidence shape, masked table, no raw cells, q from one test; scope, value rules, windows refused. 5 tests. Next: G1c. |
| 2026-12-19 | G1a | pushed direct | revalidate.js classify(previous, next, opts): five classes, reasons, from/to delta; hidden number never compared; direction flip is unsupported. 7 tests. Next: G1b. |
| 2026-12-19 | G1 split | tracker only | G1 (M) split into G1a classify, G1b recompute association and sequence, G1c recompute anomaly and temporal, G1d revalidateVersion (all S). Next: G1a. |
