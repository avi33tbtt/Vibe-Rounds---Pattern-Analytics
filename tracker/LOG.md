# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | PP3 | pushed direct | index.html: Populations tab with list and detail panel (masked counts, text only); import clears the element cache and details; 6 UI tests pass. Next: PJ4 (PP4 to PP8 wait for PP0). |
| 2026-12-18 | PP2 | pushed direct | GET /api/populations/:key: masked counts per code system, time kinds, stored hash; used_by says not recorded (C11). Fixed COLLATE bug found on PostgreSQL. Next: PP3. |
| 2026-12-18 | PP1 | pushed direct | populations-routes.js: GET /api/populations (batches, groups of 2+), counts under 5 as "<5", summary fresh/stale/none, audited; 9 tests + PostgreSQL pass. Next: PP2. |
| 2026-12-18 | PP | pushed direct | Tracker only: new phase PP (populations: list, details, delete) as rows PP0 to PP8; PD-35 proposed; PP0 is the owner's. Next: PP1. |
| 2026-12-18 | PERF2 | pushed direct | Start re-creates every cce_<batch> view from the current definition, so a redeploy alone applies PERF1 to stored batches; old view 25 s+ to 0.9 s on 2000 patients; 3 tests. Next: PJ4. |
| 2026-12-18 | PERF1 | pushed direct | Fix: date regex ran ~30x per row in cce view (OFFSET 0) and JIT off per connection. 2000 patients: over 25 s to 0.6 s; 10000: 3 s. Tests added. Next: PJ4. |
| 2026-12-18 | PJ3 | pushed direct | jobs-routes.js: GET /api/jobs/:id and POST cancel, owner only (404 for others), audited job.view/job.cancel with counts only; 6 tests pass. Next: PJ4. |
| 2026-12-18 | PJ2 | pushed direct | chunked.js: patient-bucket chunks with yield, progress, stop and merged counts; JS and SQL bucket split; equals unchunked incl. distinct patients; 8 tests pass incl. PostgreSQL. Next: PJ3. |
| 2026-12-18 | PJ1 | pushed direct | jobs.js: in-memory registry: n of N with declared steps (no free text), masked partials, cancel, TTL, stall, owner only, caps, lost after restart; 7 tests pass. Next: PJ2. |
| 2026-12-18 | PF9 | pushed direct | Elements routes serve from the stored summary only when its hash is current, else live; reply has cached and computed_at; unreadable summary falls back. PostgreSQL test pass. PF done. |
| 2026-12-18 | PF8 | pushed direct | batch-summary.js: lab flags stored per dataset hash; PostgreSQL test: same as labFlags and the labs route, recalculated after a change; no patient ids. Next: PF9. |
