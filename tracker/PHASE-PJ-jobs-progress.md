# Phase PJ: Jobs, chunks and progress for heavy work

Status: **OPEN**. Any task that scans a whole batch runs as a job with progress, cancel and chunks. Rules: `TRACKER.md` (rule 10). Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PJ12 | PJ11 | S | Move the legacy `loadBatch` calls in `cascade-routes.js` (/api/cascade/save, /examples) onto bucketed reads in a job; delete the allowlist entry in `test/heavy-work.test.js` | TODO |  | §4 | Split first if it passes the chunk guard. N9b report route must also use a job |
