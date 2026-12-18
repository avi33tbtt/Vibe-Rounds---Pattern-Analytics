# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C5 split | pushed direct | Tracker only: C5 (M) split into C5a order classifier, C5b count SQL, C5c small-cell rule on ordered counts (all S). Next: C5a. |
| 2026-12-19 | C4d | pushed direct | Planted-fixture test of the miner. Planted DM2/HbA1c has cells of 4, under min cell 5: insufficient_data. No-effect pair unsupported. 11 tests. Next: C5 (M, split first). |
| 2026-12-19 | C4c | pushed direct | assignStatus: supported, weak, unsupported, insufficient_data from run parameters only (q_max, lift_min, lift_max); association wording only. 8 tests. Next: C4d. |
| 2026-12-19 | C4b | pushed direct | adjustRun: test count and BH q over tested pairs only; untested listed with reasons, q null; inconsistent input refused. 5 tests. Next: C4c. |
| 2026-12-19 | C4a | pushed direct | assocStats: crude measures, OR and CI, Fisher p (cell under 10) else normal log-OR p; refuses pairs not ready. Hand-checked tests. Next: C4b. |
| 2026-12-19 | C4 split | pushed direct | Tracker only: C4 (L) split into C4a per-pair stats, C4b FDR over the run, C4c status, C4d planted test (all S). Next: C4a. |
| 2026-12-19 | C3c | pushed direct | applyCellRule: small-cell rule (PD-10) on pair counts; insufficient_data, masked table, no total when a cell is hidden, min cell never under 5. 6 tests. Next: C4 (L, split). |
| 2026-12-19 | C3b | pushed direct | Pair count SQL: parameterised SELECT, patients not events, five counts only. Fake-pool tests pass; PG test written but skipped (no SMOKE_DATABASE_URL). Next: C3c. |
| 2026-12-19 | C3a | pushed direct | miner-assoc.js candidates(): pairs by scope, min_exposed pre-filter, ordered and capped, pure. Selftest, 8 tests. Next: C3b. |
| 2026-12-19 | C3 split | pushed direct | Tracker only: C3 (M) split into C3a candidates, C3b 2x2 count SQL, C3c small-cell rule (all S). Next: C3a. Also removed the stale live F5 row (already archived DONE). |
| 2026-12-19 | E4 | pushed direct | Stale rule: loader marks AI reviews stale in SQL (version or latest run changed, not stored); lifecycle ignores stale and error rows. 5 tests. Phase E done. |
| 2026-12-19 | E3f | pushed direct | Result card after send: ok or error row, plausibility, flags, errors, advisory; refreshes AI panel and timeline (this review only: no read route yet). 4 tests. Next: E4. |
