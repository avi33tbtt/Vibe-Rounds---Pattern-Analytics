# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | B9 | pushed direct | Lab flag counts (copied lab-ranges.js, demo labelled) in elements route; tests pass on PostgreSQL 16. Tab columns split to B9b. Next: B9b. |
| 2026-12-18 | B8a-B8c | pushed direct | Audit rule, element routes, Elements tab; tests pass on PostgreSQL 16; .env.example REQUIRE_READONLY=false. Next: B9. |
| 2026-12-18 | B8 | pushed direct | Split B8 into B8a to B8c (audit rule, routes, tab); tracker only, no code. Next: B8a. |
| 2026-12-18 | B12 | pushed direct | cce-time.js keeps years 0001 to 0099; selftest and tests pass, matches cce-sql.js on PostgreSQL 16. Next: B8. |
| 2026-12-18 | B11 | pushed direct | import creates cce_<batch> in the same transaction; route tests pass on PostgreSQL 16. Next: B12. |
| 2026-12-18 | B10 | pushed direct | cce.js component elements (BP systolic, diastolic); selftest and 9 tests pass on PostgreSQL 16. Next: B11. |
| 2026-12-18 | plan | branch plan-final-shape | Final shape: §17, PD-31 to PD-34 proposed, flagship rows, BP, view and year fixes, phases reordered. Next: B10. |
| 2026-12-18 | B7 | pushed direct | cce-quality.js missingness counts and dataset version hash; selftest and 2 tests pass on PostgreSQL 16. Next: B8. |
| 2026-12-18 | B6 | pushed direct | cce.js medication, procedure, immunization, allergy parts; selftest, 5 tests and PostgreSQL test pass. Next: B7. |
| 2026-12-18 | B5e | pushed direct | cce-pg test from fixtures passes on PostgreSQL 16; skips without SMOKE_DATABASE_URL. Next: B6. |
