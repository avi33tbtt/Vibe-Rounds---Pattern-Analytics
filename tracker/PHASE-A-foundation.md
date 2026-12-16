# Phase A: Foundation

Status: **OPEN**. Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| A1 |  | S | `DECISIONS.md` from section 2 and 3 (owner's answers recorded; defaults marked), `README.md` skeleton (status, data-use rule, run, test, links), `.gitignore`, `.env.example` | TODO |  | §2, §3 | docs only; decisions are already ACCEPTED (2026-12-16), record them as accepted |
| A2 | A1 | S | `package.json` (scripts `start`, `test`, `smoke`), `server.js` skeleton: Express 5, `/health`, static `index.html` shell with tab bar and BEGIN/END markers; no data routes | TODO |  | §4, §8 | no new dependency beyond cohort app's list |
| A3 | A2 | M | Copy `security.js` (pinned `5536c27`): auth, roles, audit, SQL guard; add the `pa` permissions of PD-18 to the role table only; `login.html`; test | TODO |  | §2 PD-18 | copy then one small edit row; document edits in `docs/COPIED.md` |
| A4 | A3 | S | `test/copy-staleness.test.js` and `docs/COPIED.md` (module, source repo, commit, sha256); CI workflow `.github/workflows/ci.yml` running `npm test` | TODO |  | §4.2 |  |
| A5 | A3 | M | Database setup: `db.js` pools (read-write, read-only), `db-readonly.sql`, `REQUIRE_READONLY` flag, schema bootstrap runner with `pa_` tables created per row later | TODO |  | §6 | model on Case app `db-readonly.sql` |
