# Phase A: Foundation

Status: **OPEN**. Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| A3 | A2 | M | SPLIT into A3a to A3g. Copy `security.js` (pinned `5536c27`) and `login.html`, adapt roles, route permissions and audit rules to this app, wire the gate. Too big for one chunk: `security.js` is 1163 lines in three sections (sql guard, auth, audit chain). | SPLIT | 2026-12-16 | §2 PD-18 | A5 needs A3: a Needs entry naming a SPLIT row means all its children are `DONE`. Edits to the copy are listed in `docs/COPIED.md` |
| A3f | A3c, A3e | S | Wire into `server.js`: `audit(app, () => pool)` then `auth(app, () => pool, { audit })`; `/health` stays public; `GET /` redirects to `/login` when signed out; test with injected in-memory stores (no database) | TODO |  | §4 | First-admin creation from `ADMIN_EMAIL`/`ADMIN_PASSWORD` needs the database: tested in A5. Add the wiring test as `test/auth-wiring.test.js`. Also `app.set("case sensitive routing", true)` and test it: Express routes `/API/audit` to the handler but the gate only matches `/api/`, so a different case would skip the gate (found in A3c) |
| A3g | A3f | S | `login.html`: app name, title and the data-use line; remove cohort-app wording; check the `?next=` rule only allows paths that exist here; test | TODO |  | PD-17 | Log the edit in `COPIED.md` |
| A4 | A3g | S | `test/copy-staleness.test.js` and `docs/COPIED.md` (module, source repo, commit, sha256); CI workflow `.github/workflows/ci.yml` running `npm test` | TODO |  | §4.2 | `security.js` is edited, so record its base sha256 and the list of edits; byte-equality applies only to unedited copies |
| A5 | A3 | M | Database setup: `db.js` pools (read-write, read-only), `db-readonly.sql`, `REQUIRE_READONLY` flag, schema bootstrap runner with `pa_` tables created per row later | TODO |  | §6 | model on Case app `db-readonly.sql` |
