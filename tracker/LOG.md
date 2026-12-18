# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C7c | pushed direct | temporalQuery: one SELECT, aggregates only; temporalSummaryOf, temporal. Fake-pool tests; PG test equals patientWindows+changeSummary (checked on PG16). Next: C7d. |
| 2026-12-19 | C7b | pushed direct | changeSummary: pairs, median, quartiles, up/down/unchanged, exact sign test (ties out); only-pre/only-post/neither counted. Selftest, 8 tests. Next: C7c. |
| 2026-12-19 | C7a | pushed direct | miner-temporal.js patientWindows: pre/at_anchor/post/outside, every value counted, units never converted, cross-kind only if run lists the pair. Selftest, 13 tests. Next: C7b. |
| 2026-12-19 | C7 split | pushed direct | Tracker only: C7 (M) split into C7a patient windows, C7b change summary, C7c aggregate SQL, C7d small-cell rule (all S). Next: C7a. |
| 2026-12-19 | C6 | pushed direct | seqStats: direction share, ratio, exact sign test, same-day ties left out. seqStatus from q_max and direction_min. Planted order tests, 10 new tests. Next: C7 (M, split). |
| 2026-12-19 | C5c | pushed direct | applyOrderCellRule: insufficient_data on small key cell or few usable; classes under 5 masked, totals hidden; unusable share. 9 tests. C5 done. Next: C6. |
| 2026-12-19 | C5b | pushed direct | Sequence count SQL: parameterised, patients not events, nine counts only. Fake-pool tests pass; PG test ran on PostgreSQL 16 and agrees with classifyOrder. Next: C5c. |
| 2026-12-19 | C5a | pushed direct | miner-seq.js classifyOrder (day precision, inclusive window, kinds never merged, coarse and missing times counted) and tallyOrder. Selftest, 11 tests. Next: C5b. |
| 2026-12-19 | C5 split | pushed direct | Tracker only: C5 (M) split into C5a order classifier, C5b count SQL, C5c small-cell rule on ordered counts (all S). Next: C5a. |
| 2026-12-19 | C4d | pushed direct | Planted-fixture test of the miner. Planted DM2/HbA1c has cells of 4, under min cell 5: insufficient_data. No-effect pair unsupported. 11 tests. Next: C5 (M, split first). |
| 2026-12-19 | C4c | pushed direct | assignStatus: supported, weak, unsupported, insufficient_data from run parameters only (q_max, lift_min, lift_max); association wording only. 8 tests. Next: C4d. |
