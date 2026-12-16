# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/TRACKER_ARCHIVE.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-16 | A3f | zip pa-A3f-2026-12-16 | security wired into server.js (audit, gate, viewer); case-sensitive routing closes a /API/ gate bypass; auth-wiring.test.js 5 pass; npm test + security selftest ok. |
| 2026-12-16 | A3e | zip pa-A3e-2026-12-16 | Audit selftest fixtures now this app's routes and roles; no body or patient field logged (mutation-checked). security.js --selftest passes all 3 sections. |
| 2026-12-16 | A3d | zip pa-A3d-2026-12-16 | Audit RULES, BODY_KEYS (ids, count only), CAPTURE emptied for this app's actions. audit-rules.test.js 5 pass. Audit selftest still cohort fixtures: fails until A3e. |
| 2026-12-16 | A3c | zip pa-A3c-2026-12-16 | ROUTE_PERMISSIONS now this app's routes (PLAN §10); route-permissions.test.js 10 pass; auth selftest ok. Audit selftest fixtures still cohort: fails until A3e. |
| 2026-12-16 | A3b | zip pa-A3b-2026-12-16 | PD-18 permissions in ROLES; reviewer gets run and ai-review, sharing and external-eval admin only; new `user` role. roles.test.js 5 pass, selftest ok. |
| 2026-12-16 | A3a | pushed direct | `security.js`, `login.html` copied unchanged from 5536c27 (cmp identical); `docs/COPIED.md` started. Unedited `security.js --selftest` passes (3 sections). |
| 2026-12-16 | A3 | pushed direct | A3 was size M: split into A3a to A3g (copy, roles, route permissions, audit rules, audit tests, wiring, login page). Tracker only, no code. |
| 2026-12-16 | A2 | zip pa-A2-2026-12-16 | Express 5 skeleton: /health, page shell (10 tabs, markers), package.json; deps express and dotenv only. 3 tests + selftest pass. No data routes. |
| 2026-12-16 | A1 | zip pa-A1-2026-12-16 | `DECISIONS.md` (PD-1 to PD-18 accepted), `README.md` skeleton, `.gitignore`, `.env.example`. Docs only; no tests needed. |
| 2026-12-16 | DECISIONS | pushed direct | Owner accepted all proposed decisions PD-1 to PD-18 and the section 3 defaults. Marked ACCEPTED in `PLAN.md`; no code. |
| 2026-12-16 | TRACKER | pushed direct | Tracker split into `TRACKER.md` index and one file per phase under `tracker/`; Size column added. |
| 2026-12-16 | PLAN | pushed direct | `PLAN.md` written. No code yet. |
