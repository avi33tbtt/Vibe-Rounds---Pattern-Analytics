# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | PJ2 | pushed direct | chunked.js: patient-bucket chunks with yield, progress, stop and merged counts; JS and SQL bucket split; equals unchunked incl. distinct patients; 8 tests pass incl. PostgreSQL. Next: PJ3. |
| 2026-12-18 | PJ1 | pushed direct | jobs.js: in-memory registry: n of N with declared steps (no free text), masked partials, cancel, TTL, stall, owner only, caps, lost after restart; 7 tests pass. Next: PJ2. |
| 2026-12-18 | PF9 | pushed direct | Elements routes serve from the stored summary only when its hash is current, else live; reply has cached and computed_at; unreadable summary falls back. PostgreSQL test pass. PF done. |
| 2026-12-18 | PF8 | pushed direct | batch-summary.js: lab flags stored per dataset hash; PostgreSQL test: same as labFlags and the labs route, recalculated after a change; no patient ids. Next: PF9. |
| 2026-12-18 | PF7 | pushed direct | batch-summary.js refresh(): dictionary and missingness stored per dataset hash, reused when current, recalculated when data changes; equal to live queries on PostgreSQL. Next: PF8. |
| 2026-12-18 | PF6 | pushed direct | batch-summary.js + table batch_summary: put (owner), get/fresh/isStale (read-only), records refused, grant in db-readonly.sql; PostgreSQL tests pass. Next: PF7. |
| 2026-12-18 | PF5c | pushed direct | /api/elements needs parts=dictionary (400 BAD_PARTS), whole answer gone; tests fixed, 53 pass; 2 PostgreSQL tests skipped (no database). Also fixed stale route list. Next: PF6. |
| 2026-12-18 | PF5b | pushed direct | Test Cascade tab: codes from ElementData.dictionary, quality rows from ElementData.missingness, no whole answer; cascade-ui test stub serves parts; 23 tests pass. Next: PF5c. |
| 2026-12-18 | PF5a | pushed direct | index.html: shared ElementData cache (5 min, fresh batch list, cleared after import, failures not cached, read-only JSON); Elements tab uses it; Reload button; 11 tests pass. Next: PF5b. |
| 2026-12-18 | PF5 | pushed direct | Tracker only: PF5 was bigger than one chunk (4 test files, shared cache, two tabs). Split into PF5a (cache and Elements tab), PF5b (cascade tab), PF5c (parts required). Next: PF5a. |
| 2026-12-18 | PF4 | pushed direct | Elements tab shows the dictionary first; lab flags and missingness fill in with own notes and errors; fake-DOM tests (also fail if dictionary waits for labs). Next: PF5. |
