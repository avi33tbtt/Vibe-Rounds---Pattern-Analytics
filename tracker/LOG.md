# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | N5 | pushed direct | Split N5 into N5a to N5d (tab shell and step builder, window and wording, run and counts, intervals and strength and quality); tracker only, no code. Next: N5a. |
| 2026-12-18 | N4 | pushed direct | POST /api/cascade/test: patterns:run, audit cascade.test (hash and counts), read-only, counts under 5 masked, no patient ids. Next: N5 (M, split first). |
| 2026-12-18 | N3 | pushed direct | cascade-strength.js: exposed vs unexposed 2x2 (OR, CI, Fisher), left-out counts, counts under 5 masked, alternative orders; equals planted A and B. Next: N4. |
| 2026-12-18 | N2d | pushed direct | cascade-test.js: batch run over eventsSql; counts, reasons and lag (315 and 235 days) equal planted A and B, also on PostgreSQL 16. Next: N3. |
| 2026-12-18 | N2c | pushed direct | cascade-intervals.js: gap days, median and quartiles; month or year dates counted as not measurable, never guessed. Next: N2d. |
| 2026-12-18 | N2b | pushed direct | classifyPatient and tally in cascade-match.js: six classes, exclusion reasons, age and sex filters; counts equal planted A and B. Next: N2c. |
| 2026-12-18 | N2a | pushed direct | cascade-match.js: per-patient step matching, k-th episode time, unit-exact value rules; counts match planted A and B. Next: N2b. |
| 2026-12-18 | N2 | pushed direct | Split N2 into N2a to N2d (matcher, classification, intervals, batch test); tracker only, no code. Next: N2a. |
| 2026-12-18 | N1 | pushed direct | cascade-def.js: hypothesis as sequence definition with cohort require, step rules, alternative orders, neutral wording; scope.require added. Next: N2. |
| 2026-12-18 | C15 | pushed direct | tools/make-flagship.js: seeded datasets A and B, 200 patients each, planted answers in expected.json; counted independently in tests. Next: N1. |
| 2026-12-18 | C2 | pushed direct | pattern-def.js: canonical JSON, validator per kind, SHA-256 definition_hash (PD-4); hash checked against Python; tests pass. Next: C15. |
| 2026-12-18 | C1 | pushed direct | stats.js: 2x2 measures, OR with CI, Fisher, BH-FDR, sign test, median/MAD; hand-computed tests pass. Next: C2. |
