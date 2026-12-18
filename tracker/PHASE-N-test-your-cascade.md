# Phase N: Test Your Cascade

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| N9b | N7 | S | POST /api/cascade/report: route returning `buildReport` HTML (permission patterns:run, audit rule cascade.report, counts only) | TODO |  | §17 | split off N9: route and security.js lines; buildReport scans a batch, so run it as a job (PJ12d pattern: startJob + watchJob), never a sync route (test/heavy-work.test.js) |
| N10 | N9 | S | Rerun the saved definition on a second batch; compare direction and size; keep both results | TODO |  | §17 | G and J extend it |
| N11 | N10, C15 | S | Flagship end-to-end test on datasets A and B against `expected.json`; skip without database | TODO |  | §17 | release R1 gate |
