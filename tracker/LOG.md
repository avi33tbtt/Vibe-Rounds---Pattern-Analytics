# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C9c | pushed direct | rareCombinations: raw 2x2 counts, common elements seen together far less than expected, never_together, ranked by expected minus observed, cap. Selftest, 5 tests. Next: C9d. |
| 2026-12-19 | C9b | pushed direct | rankUnexpected: Fisher p, BH q over all tested pairs, residual and q cuts, low_expected listed last, cap with truncated flag. Selftest, 5 tests. Next: C9c. |
| 2026-12-19 | C9a | pushed direct | miner-anomaly.js pairExpected: expected from marginals, Pearson residual, direction, low_expected. Selftest, 6 hand-checked tests. Next: C9b. |
| 2026-12-19 | C9 split | pushed direct | Tracker only: C9 (M) split into C9a expected and residual, C9b ranking, C9c rare combinations, C9d small-cell rule, C9e planted test (all S). Next: C9a. |
| 2026-12-19 | C8c | pushed direct | applyRateCellRule: insufficient_data (unusable dates, too few usable); counts under 5 masked, totals and statistics hidden. 7 tests. Next: C9 (M, split). |
| 2026-12-19 | C8b | pushed direct | rateQuery: one SELECT, aggregates only; rateSummaryOf (shared rateStats), rates. Fake-pool tests; PG test equals eventWindows+eventRates (PG16). Next: C8c. |
| 2026-12-19 | C8 | pushed direct | eventWindows, eventRates (70% usable-time rule, patient-level sign test), rateStatus. 8 tests. Added C8b (SQL) and C8c (cell rule) as C8 children. Next: C8b. |
| 2026-12-19 | C7d | pushed direct | applyTemporalCellRule: insufficient_data under min pairs (min 5); counts under 5 masked, totals and statistics hidden with them. 6 tests. C7 done. Next: C8. |
| 2026-12-19 | C7c | pushed direct | temporalQuery: one SELECT, aggregates only; temporalSummaryOf, temporal. Fake-pool tests; PG test equals patientWindows+changeSummary (PG16). Next: C7d. |
| 2026-12-19 | C7b | pushed direct | changeSummary: pairs, median, quartiles, up/down/unchanged, exact sign test (ties out); only-pre/only-post/neither counted. Selftest, 8 tests. Next: C7c. |
| 2026-12-19 | C7a | pushed direct | miner-temporal.js patientWindows: pre/at_anchor/post/outside, every value counted, units never converted, cross-kind only if run lists the pair. Selftest, 13 tests. Next: C7b. |
