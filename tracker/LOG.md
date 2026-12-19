# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | Q3 | pushed direct | Tracker only: Q3 split into Q3a (comparable group), Q3b (trajectory difference), Q3c (patient-scope result and mask). Next: Q3a. |
| 2026-12-19 | Q2 | pushed direct | Q2: miner-patient.js patientRareCombinations and rapidLabChange (patient scope, never a population finding, masked counts), selftest, 6 tests. Next: Q3 (M, split first). |
| 2026-12-19 | Q1 | pushed direct | Q1: miner-unexpected.js stratumOf, stratifiedExpected (within age and sex strata, crude baseline), rankUnexpectedStrata (evidence tier, novelty, explained list, mask), 8 tests. Next: Q2. |
| 2026-12-19 | P3 | pushed direct | P3: miner-recur.js patternRepeats (separate occurrences of an ordered pattern in one patient) and sequenceRepeatSupport (cell rule, mask), planted test, 5 tests. Next: Q1. |
| 2026-12-19 | P2 | pushed direct | P2: recurrenceSupport (patients and rows side by side, repeaters vs recurring, cell rule, mask), planted recurrence fixture, 4 tests. Next: P3. |
| 2026-12-19 | P1 | pushed direct | P1: miner-recur.js patientRecurrence (readings, diagnoses, episodes, repeats apart; once, one_episode, recurring), tallyRecurrence, selftest, 9 tests. Next: P2. |
| 2026-12-19 | O6f | pushed direct | O6f: discover-routes targets.numeric, Discover tab numeric kind (units, pickers, summary line), 3 route and 2 UI tests; source.numeric returns the raw row. Next: P1. |
| 2026-12-19 | O6e | pushed direct | O6e: run-source.js numeric (one checked aggregate SELECT), runDiscovery numeric group (targets.numeric, progress, cancel), 4 tests. Next: O6f. |
| 2026-12-19 | O6d | pushed direct | O6d: run.js numeric kind (settings, units required), runNumeric (cell rule, BH q on Spearman p, status, mask), 6 tests; page demo block added. Next: O6e. |
| 2026-12-19 | O6c | pushed direct | O6c: miner-numeric.js numericQuery (aggregates only, ranks and corr in SQL), numericSummaryOf, numeric; 5 tests, SQL run on PostgreSQL 16. Next: O6d. |
| 2026-12-19 | O6b | pushed direct | Tracker only: O6b split into O6c (SQL aggregate), O6d (run.js numeric kind), O6e (run-source and runDiscovery group), O6f (routes and Discover tab). Next: O6c. |
| 2026-12-19 | O6b | pushed direct | Tracker only: O6b split into O6b1 (SQL aggregate), O6b2 (run.js numeric kind), O6b3 (run-source and runDiscovery group), O6b4 (routes and Discover tab). Next: O6b1. |
