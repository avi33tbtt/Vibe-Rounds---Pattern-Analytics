# Copied modules

Modules copied from other VibeRounds repos (PD-1): copy, do not edit in place; every edit is listed here by the row that made it. Row A4 adds the staleness test.

Sources: cohort app https://github.com/avi33tbtt/VibeRounds-Clinical-Analytics-App (pinned `5536c27`, 2026-12-15).

| File | Source repo | Pinned commit | Base sha256 (as copied) | Edited? | Edits (row) |
|------|-------------|---------------|-------------------------|---------|-------------|
| `security.js` | cohort app | `5536c27` | `72ab5a1404e8aa3390b93f89b9e9e47e5f1b2bf5924f0b04b288b8a9ddfa170a` | yes | A3b: `ROLES` only (reviewer gains `patterns:run`, `patterns:ai-review`; new `user` role). A3c: `ROUTE_PERMISSIONS` replaced; route asserts in the auth selftest replaced. A3d: audit `RULES`, `BODY_KEYS`, `CAPTURE` replaced. Planned: A3e audit selftest |
| `login.html` | cohort app | `5536c27` | `2a4fd49d036798f2a89933f7de5ea8f230a1530e99509ac4430f7bf9f4754d31` | not yet | none yet (A3g branding is planned) |

## Notes

- A3a (2026-12-16): both files copied byte for byte (`cmp` identical). `node security.js --selftest` passes unedited with only this repo's dependencies (express, dotenv): sql-guard, auth and audit sections all pass, no database and no network.
- A3b (2026-12-16): edited the `ROLES` table in the auth section only. `reviewer` = `app:access`, `patterns:review`, `patterns:run`, `patterns:ai-review`. New `user` role = `app:access` (the PD-18 ordinary user; the cohort copy had only admin and reviewer). `patterns:share`, `patterns:share-cases` and `patterns:external-eval` are held by `admin` alone (`*`). Edited sha256 of `security.js` is recorded by A4. Tests: `test/roles.test.js`; `node security.js --selftest` still passes.
- A3c (2026-12-16): `ROUTE_PERMISSIONS` replaced with the section 10 routes (cohort rules for patterns status/certainty, market, imports and batch deletes removed). Where a route is read by all but changed by a role, a GET rule precedes a `*` rule (fail closed for other methods). `/api/packages/cases` is reserved for case packages (`patterns:share-cases`) and is listed before `/api/packages` (`patterns:share`). In the auth selftest only the cohort route asserts were replaced by this app's. The audit selftest still holds cohort fixtures that now fail (batch delete, import): row A3e.
- A3d (2026-12-16): audit rule tables replaced (rules, `BODY_KEYS`, `CAPTURE`); hash chain, middleware, store and viewer routes untouched. `BODY_KEYS` = `batchId`, `runId`, `patternId`, `version`, `mode`, `decision`, `count` (the cohort keys `name`, `cohortId`, `maxPatients` are gone). `CAPTURE` is empty (the SQL and analytic captures belonged to cohort routes; helpers `scalars`, `sqlInfo`, `sha16` stay, `scalars` is still used for `req.auditDetails`). Beyond the row's list I added `pattern.save` and `relation.change` (routes in PLAN section 10) and `audit.view` for the log viewer. Categories: case packages are `phi`, aggregate packages `sharing`, the AI preview `external`. The audit self-test still holds cohort fixtures and fails until A3e.
