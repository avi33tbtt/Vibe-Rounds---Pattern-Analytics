# Phase B: Data in, contextual elements

Status: **OPEN** (started 2026-12-17). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| B8a | B7, B10, B11 | S | Audit rule `elements.view` for `GET /api/elements*` in `security.js`; update `docs/COPIED.md`; test | TODO |  | §8 | no rule matches the route today; goes before B8b |
| B8b | B8a | S | `elements-routes.js`, wired in `server.js`: `GET /api/elements/batches` and `GET /api/elements?batch=` (dictionary: resource, system, code, display, count, patients, time kinds, precision; missingness); read-only pool; test | TODO |  | §10 | batch checked with `validSuffix`; counts only |
| B8c | B8b | S | Elements tab in `index.html`: batch picker, dictionary table, time kinds, missingness; test | TODO |  | §8 | textContent only |
| B9 | B3, B6 | S | Lab flags from copied `lab-ranges.js` on lab elements (demo ranges labelled) | TODO |  | §5.1 |  |
