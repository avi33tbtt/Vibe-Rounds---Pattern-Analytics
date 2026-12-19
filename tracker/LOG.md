# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | R2 | pushed direct | Tracker only: R2 split into R2a (graph model), R2b (SVG and text alternative), R2c (click figures), R2d (filters and expand). Next: R2a. |
| 2026-12-19 | R1 | pushed direct | R1: Discover tab Cascades group and evidence card: denominators by outcome, left-out reasons, total only when nothing hidden, batch quality report; 3 UI tests. Next: R2 (M, split first). |
| 2026-12-19 | Q3c | pushed direct | Q3c: miner-patient.js patientTrajectory (comparable group plus trajectory difference, patient scope, masked counts only, owner detail), 5 tests; phase Q done. Next: R1. |
| 2026-12-19 | Q3b | pushed direct | Q3b: miner-patient.js trajectoryDifference (change from first reading at offsets vs reference median and MAD, no_spread, min_points never under 5), 6 tests. Next: Q3c. |
| 2026-12-19 | Q3a | pushed direct | Q3a: miner-patient.js comparableGroup (same sex and age band, optional encounter band, min_reference never under 5, target_unknown, masked size), 6 tests. Next: Q3b. |
| 2026-12-19 | Q3 | pushed direct | Tracker only: Q3 split into Q3a (comparable group), Q3b (trajectory difference), Q3c (patient-scope result and mask). Next: Q3a. |
| 2026-12-19 | Q2 | pushed direct | Q2: miner-patient.js patientRareCombinations and rapidLabChange (patient scope, never a population finding, masked counts), selftest, 6 tests. Next: Q3 (M, split first). |
| 2026-12-19 | Q1 | pushed direct | Q1: miner-unexpected.js stratumOf, stratifiedExpected (within age and sex strata, crude baseline), rankUnexpectedStrata (evidence tier, novelty, explained list, mask), 8 tests. Next: Q2. |
| 2026-12-19 | P3 | pushed direct | P3: miner-recur.js patternRepeats (separate occurrences of an ordered pattern in one patient) and sequenceRepeatSupport (cell rule, mask), planted test, 5 tests. Next: Q1. |
| 2026-12-19 | P2 | pushed direct | P2: recurrenceSupport (patients and rows side by side, repeaters vs recurring, cell rule, mask), planted recurrence fixture, 4 tests. Next: P3. |
| 2026-12-19 | P1 | pushed direct | P1: miner-recur.js patientRecurrence (readings, diagnoses, episodes, repeats apart; once, one_episode, recurring), tallyRecurrence, selftest, 9 tests. Next: P2. |
| 2026-12-19 | O6f | pushed direct | O6f: discover-routes targets.numeric, Discover tab numeric kind (units, pickers, summary line), 3 route and 2 UI tests; source.numeric returns the raw row. Next: P1. |
