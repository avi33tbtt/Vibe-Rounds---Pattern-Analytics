# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | PF, PJ | pushed direct | Tracker only: phases PF (9 rows, speed) and PJ (11 rows, jobs and progress), rule 10 for all heavy work, two-letter phase codes in tracker.js. Next: PF1. |
| 2026-12-18 | N9 | pushed direct | cascade-report.js: HTML report of a tested question (definition, dataset version, denominators, state, strata, missingness, limits); 5 tests pass. Route split to N9b. |
| 2026-12-18 | D3 | pushed direct | registry.js: lifecycle() with table-driven test of all six states, listPatterns (filters, paging), getPattern; PostgreSQL tests pass. Next: N9. |
| 2026-12-18 | N7 | pushed direct | POST /api/cascade/save: server reruns the test, saves a pre-specified Draft (new, new version or evidence only); permission, audit, PostgreSQL test. Next: D3. |
| 2026-12-18 | D2c | pushed direct | registry.js: same definition on an existing pattern adds one evidence row to that version only; PostgreSQL test. Next: D3. |
| 2026-12-18 | D2b | pushed direct | registry.js: changed definition = next version, current_version raised, locked against parallel saves; rollback tested. Next: D2c. |
| 2026-12-18 | D2a | pushed direct | registry.js saveDraft: new pattern, version 1, hash and first evidence in one transaction; PostgreSQL tests incl. rollback pass. Next: D2b. |
| 2026-12-18 | D2 | pushed direct | Split D2 (M) into D2a to D2c, each S (tracker only). Next: D2a. |
| 2026-12-18 | D1 | pushed direct | registry-schema.js: pa_pattern, pa_pattern_version, pa_evidence, PAT- ids, append-only triggers; real PostgreSQL test passes. Next: D2 (size M, split first). |
| 2026-12-18 | N12 | pushed direct | cascade-strata.js: crude beside age, sex, encounter and follow-up strata; disagreement flag; reverse order; in /api/cascade/test. Next: D1 (N7 needs D2). |
| 2026-12-18 | N8 | pushed direct | cascade-state.js: six answer states with a reason, returned by /api/cascade/test; not on the tab yet. Next: N12. |
| 2026-12-18 | N6b | pushed direct | Example patients on the tab: three groups, cleared on change, plain 403 message. Next: N8. |
