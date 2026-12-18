# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C11 split | pushed direct | Tracker only: C11 (M) split into C11a schema, b params, c run record, d association, e sequence, f temporal and rates, g anomaly, h job (all S). Next: C11a. |
| 2026-12-19 | C10 | pushed direct | patientOutliers: value and interval outliers on median/MAD; no_spread and min_n guards; masked view counts only, owner detail. 8 tests. Next: C11 (M, split). |
| 2026-12-19 | C9e | pushed direct | Planted test: DM2/HbA1c has cells of 4 so PD-10 keeps it untested (residual 6/sqrt10 hand-checked); control not listed; 3 never-together; cap; masking. 7 tests. C9 done. Next: C10. |
| 2026-12-19 | C9d | pushed direct | applyAnomalyCellRule: cells under 5 show <5, totals, expected, residual, p, q, never_together hidden with them; item stays listed; owner mask false. 5 tests. Next: C9e. |
| 2026-12-19 | C9c | pushed direct | rareCombinations: raw 2x2 counts, common elements seen together far less than expected, never_together, ranked by expected minus observed, cap. Selftest, 5 tests. Next: C9d. |
| 2026-12-19 | C9b | pushed direct | rankUnexpected: Fisher p, BH q over all tested pairs, residual and q cuts, low_expected listed last, cap with truncated flag. Selftest, 5 tests. Next: C9c. |
| 2026-12-19 | C9a | pushed direct | miner-anomaly.js pairExpected: expected from marginals, Pearson residual, direction, low_expected. Selftest, 6 hand-checked tests. Next: C9b. |
| 2026-12-19 | C9 split | pushed direct | Tracker only: C9 (M) split into C9a expected and residual, C9b ranking, C9c rare combinations, C9d small-cell rule, C9e planted test (all S). Next: C9a. |
| 2026-12-19 | C8c | pushed direct | applyRateCellRule: insufficient_data (unusable dates, too few usable); counts under 5 masked, totals and statistics hidden. 7 tests. Next: C9 (M, split). |
| 2026-12-19 | C8b | pushed direct | rateQuery: one SELECT, aggregates only; rateSummaryOf (shared rateStats), rates. Fake-pool tests; PG test equals eventWindows+eventRates (PG16). Next: C8c. |
| 2026-12-19 | C8 | pushed direct | eventWindows, eventRates (70% usable-time rule, patient-level sign test), rateStatus. 8 tests. Added C8b (SQL) and C8c (cell rule) as C8 children. Next: C8b. |
| 2026-12-19 | C7d | pushed direct | applyTemporalCellRule: insufficient_data under min pairs (min 5); counts under 5 masked, totals and statistics hidden with them. 6 tests. C7 done. Next: C8. |
