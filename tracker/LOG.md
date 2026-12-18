# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C7 split | pushed direct | Tracker only: C7 (M) split into C7a patient windows, C7b change summary, C7c aggregate SQL, C7d small-cell rule (all S). Next: C7a. |
| 2026-12-19 | C6 | pushed direct | seqStats: direction share, ratio, exact sign test, same-day ties left out. seqStatus from q_max and direction_min. Planted order tests, 10 new tests. Next: C7 (M, split). |
| 2026-12-19 | C5c | pushed direct | applyOrderCellRule: insufficient_data on small key cell or few usable; classes under 5 masked, totals hidden; unusable share. 9 tests. C5 done. Next: C6. |
| 2026-12-19 | C5b | pushed direct | Sequence count SQL: parameterised, patients not events, nine counts only. Fake-pool tests pass; PG test ran on PostgreSQL 16 and agrees with classifyOrder. Next: C5c. |
| 2026-12-19 | C5a | pushed direct | miner-seq.js classifyOrder (day precision, inclusive window, kinds never merged, coarse and missing times counted) and tallyOrder. Selftest, 11 tests. Next: C5b. |
| 2026-12-19 | C5 split | pushed direct | Tracker only: C5 (M) split into C5a order classifier, C5b count SQL, C5c small-cell rule on ordered counts (all S). Next: C5a. |
| 2026-12-19 | C4d | pushed direct | Planted-fixture test of the miner. Planted DM2/HbA1c has cells of 4, under min cell 5: insufficient_data. No-effect pair unsupported. 11 tests. Next: C5 (M, split first). |
| 2026-12-19 | C4c | pushed direct | assignStatus: supported, weak, unsupported, insufficient_data from run parameters only (q_max, lift_min, lift_max); association wording only. 8 tests. Next: C4d. |
| 2026-12-19 | C4b | pushed direct | adjustRun: test count and BH q over tested pairs only; untested listed with reasons, q null; inconsistent input refused. 5 tests. Next: C4c. |
| 2026-12-19 | C4a | pushed direct | assocStats: crude measures, OR and CI, Fisher p (cell under 10) else normal log-OR p; refuses pairs not ready. Hand-checked tests. Next: C4b. |
| 2026-12-19 | C4 split | pushed direct | Tracker only: C4 (L) split into C4a per-pair stats, C4b FDR over the run, C4c status, C4d planted test (all S). Next: C4a. |
| 2026-12-19 | C3c | pushed direct | applyCellRule: small-cell rule (PD-10) on pair counts; insufficient_data, masked table, no total when a cell is hidden, min cell never under 5. 6 tests. Next: C4 (L, split). |
