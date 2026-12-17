# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-17 | A5c | zip pa-A5c-2026-12-17 | schema.js bootstrap runner; 3 tests pass; run twice against PostgreSQL 16. |
| 2026-12-17 | A5b | zip pa-A5c-2026-12-17 | db-readonly.sql and start-up check; 4 tests pass; checked on PostgreSQL 16: writes and users refused. |
| 2026-12-17 | A5a | zip pa-A5c-2026-12-17 | db.js pools, REQUIRE_READONLY fails closed, pg added; 3 tests pass. |
| 2026-12-17 | A4 | zip pa-A5-2026-12-17 | copy-staleness.test.js and CI workflow added; npm test 29 pass locally, CI not yet run on GitHub. |
| 2026-12-17 | A3g | zip pa-A5-2026-12-17 | login.html branded with data-use line, /about link removed; login-page.test.js 2 pass. |
| 2026-12-17 | A5 | zip pa-A5-2026-12-17 | A5 was size M: split into A5a to A5d (pools, read-only role, schema runner, server wiring). Tracker only, no code. |
| 2026-12-17 | ENHANCE | zip pa-enhance-2026-12-17 | Added future locked phases U to Z (29 rows), plan §14 to §16, PD-27 to PD-30. Docs only, no code. |
| 2026-12-16 | CASCADE | pushed direct | Cascade plan and phases M to T added; plan split into plan/; archive under docs/archive/; tools/tracker.js added. |
| 2026-12-16 | A3f | zip pa-A3f-2026-12-16 | security wired into server.js (audit, gate, viewer); case-sensitive routing closes a /API/ gate bypass; auth-wiring.test.js 5 pass; npm test + security selftest ok. |
| 2026-12-16 | A3e | zip pa-A3e-2026-12-16 | Audit selftest fixtures now this app's routes and roles; no body or patient field logged (mutation-checked). security.js --selftest passes all 3 sections. |
