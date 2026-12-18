# Phase PJ: Jobs, chunks and progress for heavy work

Status: **OPEN**. Any task that scans a whole batch runs as a job with progress, cancel and chunks. Rules: `TRACKER.md` (rule 10). Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PJ1 |  | S | `jobs.js`: in-memory job registry (create, progress done/total, partial masked result, cancel, TTL, owner-scoped, caps per user and total); a restart reports `lost` | TODO |  | §4 | Selftest. No record values in progress text |
| PJ2 |  | S | `chunked.js`: run work in patient-bucket chunks, yield to the event loop between chunks, report progress, stop on cancel, merge counts | TODO |  | §4 | Test: chunked result equals unchunked, distinct patients too |
| PJ3 | PJ1 | S | `jobs-routes.js` + `security.js`: GET `/api/jobs/:id`, POST cancel; owner only; audit with counts only | TODO |  | §4 | Mounted in `server.js` (1 line) |
| PJ4 | PJ3 | S | `index.html`: `watchJob(id, onDone)` shared widget: progress bar, "n of N", cancel, error and lost states | TODO |  | §4 | One UI section. Used by all later job screens |
| PJ5 | PJ2 | S | `cascade-test.js` + `cce-events.js`: load and classify one patient bucket at a time, merge; same answer as `loadBatch` | TODO |  | §4 | Peak memory drops. Same masked answer |
| PJ6 | PJ3, PJ5 | S | `cascade-routes.js` + `security.js`: `/api/cascade/test/start` runs the test as a job, result fetched by job id; sync route kept for tiny batches | TODO |  | §4 | Audit rule `cascade.test` unchanged in content |
| PJ7 | PJ4, PJ6 | S | `index.html` Test Cascade tab runs through the job with progress and cancel | TODO |  | §4 | One UI section |
| PJ8 | PJ3, PF7 | S | `import-routes.js`: after an import, build the view and refresh the batch summary as a job, so the import reply does not wait | TODO |  | §4 | Import state shows the step |
| PJ9 | PJ4, PJ8 | S | Import screen shows every step with progress: upload chunks, store, view, summary | TODO |  | §4 | Reuse `watchJob`; `import-client.js` chunks stay |
| PJ10 |  | S | `db.js`: `statement_timeout` and a pool size for the read-only pool, set by env with safe defaults; clear error text when hit | TODO |  | §4 | One query can no longer hold the server for minutes |
| PJ11 | PJ6 | S | `test/heavy-work.test.js`: fails when a route file calls `loadBatch` or a whole-batch scan outside a job, except a short allowlist of legacy routes | TODO |  | §4 | Allowlist entries each name the row that removes them |
