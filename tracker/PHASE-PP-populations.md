# Phase PP: Populations (list, details, delete)

Status: **OPEN** (owner request, 2026-12-18). An import is a population (`batch:<suffix>`, or `group:<base>` for `<base>` and `<base>_<n>`, see `population.js`); no new table is needed to list one. Rules: `TRACKER.md`. Delete keeps patterns and masked evidence (PD-35).

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PP6 | PP5 | S | `populations-routes.js` + `security.js`: GET `.../delete-plan`, DELETE `/api/populations/:key` with `{confirm: key}`; permission `data:delete` (admin only); audit `population.delete`, counts only | TODO |  | §10 | Wrong confirm text is a 400 before any SQL |
| PP7 | PP3, PP6 | S | `index.html`: Delete on the detail panel: shows the plan, asks to type the name, then deletes; clears the ElementData cache | TODO |  | §8 | One UI section |
| PP8 | PP6 | S | `test/population-safety.test.js`: read-only role, reviewer and user cannot delete; bad or reserved names never reach SQL; patterns and evidence remain; tombstone is append-only | TODO |  | §12 | Safety tests only |
