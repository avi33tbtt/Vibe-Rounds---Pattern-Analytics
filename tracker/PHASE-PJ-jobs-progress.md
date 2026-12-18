# Phase PJ: Jobs, chunks and progress for heavy work

Status: **OPEN**. Any task that scans a whole batch runs as a job with progress, cancel and chunks. Rules: `TRACKER.md` (rule 10). Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PJ12d | PJ12c | S | `POST /api/cascade/save/start`: job reruns the test, then `saveDraft` in the last step (owner pool, signed-in user); sync save and `route()` removed; delete the `cascade-routes.js` entry in `test/heavy-work.test.js` | TODO |  | §4, §17 | client never sends statistics |
| PJ12e | PJ12d | S | index.html: Save as Draft runs `watchJob` on `/save/start` and shows the saved id | TODO |  | §8 | N9b report must also be a job |
