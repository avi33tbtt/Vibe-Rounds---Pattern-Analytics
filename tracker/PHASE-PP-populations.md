# Phase PP: Populations (list, details, delete)

Status: **OPEN** (owner request, 2026-12-18). An import is a population (`batch:<suffix>`, or `group:<base>` for `<base>` and `<base>_<n>`, see `population.js`); no new table is needed to list one. Rules: `TRACKER.md`. Delete keeps patterns and masked evidence (PD-35).

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PP0 | | S | (YOU) Accept or change PD-35 in `DECISIONS.md`: what stays when a population is deleted | BLOCKED |  | §2 | Waits for you. Blocks PP4 to PP8; PP1 to PP3 do not wait |
| PP1 | | S | `populations-routes.js` + `security.js`: GET `/api/populations`: one entry per batch and group: patients, resources per type, import times, summary fresh or stale; counts only, cells under 5 shown as "<5" | TODO |  | §10 | Read-only pool. Mounted in `server.js` (1 line) |
| PP2 | PP1 | S | Same files: GET `/api/populations/:key` details: counts per resource and code system, time kinds, dataset hash, runs and patterns that used it (counts) | TODO |  | §10 | Key checked by `population.js`, never put into SQL unchecked |
| PP3 | PP2 | S | `index.html`: Populations tab: list and detail panel | TODO |  | §8 | One UI section. Cache from PF5a cleared after import |
| PP4 | PP0 | S | `population-delete.js`: `plan(pool, key)` dry run (tables, rows, views, summaries, runs citing it) and append-only table `population_deleted` (key, counts, who, when; no patient data) | TODO |  | §6 | Owner pool. Tombstone is never updated or deleted |
| PP5 | PP4 | S | `population-delete.js`: `remove(pool, key, who)` in one transaction: drop view and `fhir_*_<suffix>` tables, delete `batch_summary` rows, write the tombstone | TODO |  | §6 | Refuses `emr`, unknown keys and a batch with a running job. A group removes all its batches or none |
| PP6 | PP5 | S | `populations-routes.js` + `security.js`: GET `.../delete-plan`, DELETE `/api/populations/:key` with `{confirm: key}`; permission `data:delete` (admin only); audit `population.delete`, counts only | TODO |  | §10 | Wrong confirm text is a 400 before any SQL |
| PP7 | PP3, PP6 | S | `index.html`: Delete on the detail panel: shows the plan, asks to type the name, then deletes; clears the ElementData cache | TODO |  | §8 | One UI section |
| PP8 | PP6 | S | `test/population-safety.test.js`: read-only role, reviewer and user cannot delete; bad or reserved names never reach SQL; patterns and evidence remain; tombstone is append-only | TODO |  | §12 | Safety tests only |
