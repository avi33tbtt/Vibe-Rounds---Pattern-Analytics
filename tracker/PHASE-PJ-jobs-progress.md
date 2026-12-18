# Phase PJ: Jobs, chunks and progress for heavy work

Status: **OPEN**. Any task that scans a whole batch runs as a job with progress, cancel and chunks. Rules: `TRACKER.md` (rule 10). Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PJ10 |  | S | `db.js`: `statement_timeout` and a pool size for the read-only pool, set by env with safe defaults; clear error text when hit | TODO |  | §4 | One query can no longer hold the server for minutes |
| PJ11 | PJ6 | S | `test/heavy-work.test.js`: fails when a route file calls `loadBatch` or a whole-batch scan outside a job, except a short allowlist of legacy routes | TODO |  | §4 | Allowlist entries each name the row that removes them |
