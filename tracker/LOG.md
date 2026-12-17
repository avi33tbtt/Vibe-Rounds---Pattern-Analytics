# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | B11 | pushed direct | import creates cce_<batch> in the same transaction; route tests pass on PostgreSQL 16. Next: B12. |
| 2026-12-18 | B10 | pushed direct | cce.js component elements (BP systolic, diastolic); selftest and 9 tests pass on PostgreSQL 16. Next: B11. |
| 2026-12-18 | plan | branch plan-final-shape | Final shape: §17, PD-31 to PD-34 proposed, flagship rows, BP, view and year fixes, phases reordered. Next: B10. |
| 2026-12-18 | B7 | pushed direct | cce-quality.js missingness counts and dataset version hash; selftest and 2 tests pass on PostgreSQL 16. Next: B8. |
| 2026-12-18 | B6 | pushed direct | cce.js medication, procedure, immunization, allergy parts; selftest, 5 tests and PostgreSQL test pass. Next: B7. |
| 2026-12-18 | B5e | pushed direct | cce-pg test from fixtures passes on PostgreSQL 16; skips without SMOKE_DATABASE_URL. Next: B6. |
| 2026-12-18 | B5d | pushed direct | cce.js Encounter part and viewSql; selftest and 4 tests pass. Next: B5e. |
| 2026-12-18 | B5c | pushed direct | cce.js Observation part; selftest and 3 tests pass. Next: B5d. |
| 2026-12-18 | B5b | pushed direct | cce.js Condition part; selftest and 2 tests pass. Next: B5c. |
| 2026-12-18 | B5a | pushed direct | cce-sql.js: SQL for t, t_kind, t_precision, t_end; selftest and 3 tests pass; matched timeOf on PostgreSQL 16. Next: B5b. |
