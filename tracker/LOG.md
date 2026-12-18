# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | PF5 | pushed direct | Tracker only: PF5 was bigger than one chunk (4 test files, shared cache, two tabs). Split into PF5a (cache and Elements tab), PF5b (cascade tab), PF5c (parts required). Next: PF5a. |
| 2026-12-18 | PF4 | pushed direct | Elements tab shows the dictionary first; lab flags and missingness fill in with own notes and errors; fake-DOM tests (also fail if dictionary waits for labs). Next: PF5. |
| 2026-12-18 | PF3 | pushed direct | Elements in parts: parts=dictionary, /labs, /missingness (audited, permissioned); default still whole until PF4; PostgreSQL test: parts add up to whole. Next: PF4. |
| 2026-12-18 | PF2 | pushed direct | cce-flags.js: slim lab query (matching component picked in SQL); PostgreSQL test: same flags as old query, unused fields not sent, under a third of the bytes. Next: PF3. |
| 2026-12-18 | PF1 | pushed direct | perf.js: step timings in Server-Timing and one log line (names and ms only); elements routes timed; 3 tests pass, PostgreSQL test skipped (no database). Next: PF2. |
| 2026-12-18 | PF, PJ | pushed direct | Tracker only: phases PF (9 rows, speed) and PJ (11 rows, jobs and progress), rule 10 for all heavy work, two-letter phase codes in tracker.js. Next: PF1. |
| 2026-12-18 | N9 | pushed direct | cascade-report.js: HTML report of a tested question (definition, dataset version, denominators, state, strata, missingness, limits); 5 tests pass. Route split to N9b. |
| 2026-12-18 | D3 | pushed direct | registry.js: lifecycle() with table-driven test of all six states, listPatterns (filters, paging), getPattern; PostgreSQL tests pass. Next: N9. |
| 2026-12-18 | N7 | pushed direct | POST /api/cascade/save: server reruns the test, saves a pre-specified Draft (new, new version or evidence only); permission, audit, PostgreSQL test. Next: D3. |
| 2026-12-18 | D2c | pushed direct | registry.js: same definition on an existing pattern adds one evidence row to that version only; PostgreSQL test. Next: D3. |
| 2026-12-18 | D2b | pushed direct | registry.js: changed definition = next version, current_version raised, locked against parallel saves; rollback tested. Next: D2c. |
| 2026-12-18 | D2a | pushed direct | registry.js saveDraft: new pattern, version 1, hash and first evidence in one transaction; PostgreSQL tests incl. rollback pass. Next: D2b. |
