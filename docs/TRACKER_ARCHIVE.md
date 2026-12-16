# Tracker archive

Finished rows and old log lines are appended here with `>>`. **Never read this file** in a session.

| A1 | | S | DONE 2026-12-16: DECISIONS.md (PD-1..PD-18 accepted), README skeleton, .gitignore, .env.example | zip pa-A1-2026-12-16 |
| A2 | A1 | S | DONE 2026-12-16: package.json (start, test, smoke), server.js skeleton (Express 5, /health, page), index.html shell with 10 tabs and BEGIN/END markers, test/server.test.js | zip pa-A2-2026-12-16 |
| A3a | A2 | S | DONE 2026-12-16: security.js and login.html copied byte for byte from cohort app 5536c27; docs/COPIED.md started; unedited selftest passes | pushed direct |
| A3b | A2 | S | DONE 2026-12-16: PD-18 permissions in ROLES (reviewer adds run and ai-review; share, share-cases, external-eval admin only via `*`), new `user` role (app:access only), test/roles.test.js, npm test globs test/*.test.js | zip pa-A3b-2026-12-16 |
| A3c | A3b | S | DONE 2026-12-16: `ROUTE_PERMISSIONS` replaced with this app's routes (PLAN §10; reserved `/api/packages/cases` -> patterns:share-cases), auth selftest route asserts updated, test/route-permissions.test.js (table of 44 routes) | zip pa-A3c-2026-12-16 |
| A3d | A2 | S | DONE 2026-12-16: audit `RULES` (audit view/export/verify, data.import, pattern.run/save/revalidate/review.ai/review.human, relation.change, package.export and .cases, eval.record), `BODY_KEYS` (ids, mode, decision, count), `CAPTURE` emptied; test/audit-rules.test.js | zip pa-A3d-2026-12-16 |
| A3e | A3d | S | DONE 2026-12-16: audit self-test fixtures replaced with this app's routes (rule per action, role checks for admin/reviewer/user/unknown, no body or patient fields logged); `node security.js --selftest` passes all 3 sections | zip pa-A3e-2026-12-16 |
| A3f | A3c, A3e | S | DONE 2026-12-16: server.js wires audit then auth then audit.routes(); case sensitive routing; injectable stores/getPool; /health public, / redirects to /login; test/auth-wiring.test.js (5 tests, in-memory stores); A2 tests run with AUTH_DISABLED | zip pa-A3f-2026-12-16 |
