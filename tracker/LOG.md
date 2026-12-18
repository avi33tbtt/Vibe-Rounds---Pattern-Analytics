# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | IS (plan) | pushed direct | Tracker-only: CS8 Interestingness Score, PD-36 (proposed), phase IS (IS1 to IS7, locked). Missing evidence = Not yet assessed, never 0. Next: PJ11. |
| 2026-12-18 | PJ10 | pushed direct | db.js: read-only pool statement timeout + size from env (safe defaults, bad values warned), dbErrorInfo plain text; owner pool untouched. Routes not wired to it yet. Next: PJ11. |
| 2026-12-18 | PJ9 | pushed direct | Import screen: step lines (read, upload, store+view, summaries), last summary job followed with watchJob, older part jobs cancelled. 5 new UI tests pass. PJ phase next: PJ10. |
| 2026-12-18 | PJ8 | pushed direct | Import reply carries summary_job; summaries refresh as a job after COMMIT (step per kind, cancel, batch busy). View stays in the import transaction (B11). 6 tests pass. Next: PJ9. |
| 2026-12-18 | PJ7 | pushed direct | Test Cascade tab runs as a job: watchJob progress + Cancel, result on done, field change cancels it. 8 new UI tests pass; synced terminology-status route list (PP3 left it failing). Next: PJ8. |
| 2026-12-18 | PJ6 | pushed direct | /api/cascade/test/start: 202 + job id, bucket reads with progress/cancel, result via /api/jobs/:id; audit+perm rules; populations busy() real. Strata still need all events. Next: PJ7. |
| 2026-12-18 | PJ5 | pushed direct | cce-events.js eventsQuery + cascade-test.js testBatchChunked: one patient bucket at a time, same masked answer as testBatch; PG part not run here. Next: PJ6. |
| 2026-12-18 | PJ4 | pushed direct | index.html: watchJob(id, onDone, opts) widget: bar, step n of N, cancel, failed/cancelled/lost/missing/unreachable; 8 UI tests pass. Next: PJ5. |
| 2026-12-18 | PP8 | pushed direct | test/population-safety.test.js: roles, read-only, bad names, patterns and evidence untouched, tombstone append-only; remove() checks key first. PP done. Next: PJ4. |
| 2026-12-18 | PP7 | pushed direct | index.html: Delete on the Populations detail: plan, typed name, DELETE, element cache cleared, list reloaded; 11 UI tests pass. Next: PP8. |
| 2026-12-18 | PP6 | pushed direct | Delete-plan and DELETE routes, data:delete (admin only), audit population.delete counts only; bad confirm is 400 before SQL. Real busy check still due. Next: PP7. |
| 2026-12-18 | PP5 | pushed direct | population-delete.js: remove() in one transaction (drop views, tables, summaries, tombstone); refuses emr, unknown, running job. PG test not run here. Next: PP6. |
