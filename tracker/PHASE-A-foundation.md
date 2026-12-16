# Phase A: Foundation

Status: **OPEN**. Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| A3g | A3f | S | `login.html`: app name, title and the data-use line; remove cohort-app wording; check the `?next=` rule only allows paths that exist here; test | TODO |  | PD-17 | Log the edit in `COPIED.md` |
| A4 | A3g | S | `test/copy-staleness.test.js` and `docs/COPIED.md` (module, source repo, commit, sha256); CI workflow `.github/workflows/ci.yml` running `npm test` | TODO |  | §4.2 | `security.js` is edited, so record its base sha256 and the list of edits; byte-equality applies only to unedited copies |
| A5 | A3 | M | Database setup: `db.js` pools (read-write, read-only), `db-readonly.sql`, `REQUIRE_READONLY` flag, schema bootstrap runner with `pa_` tables created per row later | TODO |  | §6 | model on Case app `db-readonly.sql`. Wiring is ready (A3f): pass the pool as `getPool` to `createApp({ getPool })`, then `await app.locals.security.ready()` at start (creates the tables and the first admin from `ADMIN_EMAIL`/`ADMIN_PASSWORD`); until then `start()` warns that nobody can sign in. Test the first-admin path against a real database in the smoke test |
