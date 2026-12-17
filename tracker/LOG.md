# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-17 | A4 | zip pa-A5-2026-12-17 | copy-staleness.test.js and CI workflow added; npm test 29 pass locally, CI not yet run on GitHub. |
| 2026-12-17 | A3g | zip pa-A5-2026-12-17 | login.html branded with data-use line, /about link removed; login-page.test.js 2 pass. |
| 2026-12-17 | A5 | zip pa-A5-2026-12-17 | A5 was size M: split into A5a to A5d (pools, read-only role, schema runner, server wiring). Tracker only, no code. |
| 2026-12-17 | ENHANCE | zip pa-enhance-2026-12-17 | Added future locked phases U to Z (29 rows), plan §14 to §16, PD-27 to PD-30. Docs only, no code. |
| 2026-12-16 | CASCADE | pushed direct | Cascade plan and phases M to T added; plan split into plan/; archive under docs/archive/; tools/tracker.js added. |
| 2026-12-16 | A3f | zip pa-A3f-2026-12-16 | security wired into server.js (audit, gate, viewer); case-sensitive routing closes a /API/ gate bypass; auth-wiring.test.js 5 pass; npm test + security selftest ok. |
| 2026-12-16 | A3e | zip pa-A3e-2026-12-16 | Audit selftest fixtures now this app's routes and roles; no body or patient field logged (mutation-checked). security.js --selftest passes all 3 sections. |
| 2026-12-16 | A3d | zip pa-A3d-2026-12-16 | Audit RULES, BODY_KEYS (ids, count only), CAPTURE emptied for this app's actions. audit-rules.test.js 5 pass. Audit selftest still cohort fixtures: fails until A3e. |
| 2026-12-16 | A3c | zip pa-A3c-2026-12-16 | ROUTE_PERMISSIONS now this app's routes (PLAN §10); route-permissions.test.js 10 pass; auth selftest ok. Audit selftest fixtures still cohort: fails until A3e. |
| 2026-12-16 | A3b | zip pa-A3b-2026-12-16 | PD-18 permissions in ROLES; reviewer gets run and ai-review, sharing and external-eval admin only; new `user` role. roles.test.js 5 pass, selftest ok. |
