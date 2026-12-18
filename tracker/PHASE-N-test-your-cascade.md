# Phase N: Test Your Cascade

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| N9b | N7 | S | POST /api/cascade/report: route returning `buildReport` HTML (permission patterns:run, audit rule cascade.report, counts only) | TODO |  | §17 | split off N9: route and security.js lines |
| N10 | N9 | S | Rerun the saved definition on a second batch; compare direction and size; keep both results | TODO |  | §17 | G and J extend it |
| N11 | N10, C15 | S | Flagship end-to-end test on datasets A and B against `expected.json`; skip without database | TODO |  | §17 | release R1 gate |
| N13 | N7, PJ12e | S | Units per lab code: `/api/elements/labs` entries carry `units: [{unit, n}]` (most used first, `n` after the small-cell rule PD-10, counts only); computed in the `lab_flags` summary job, stored and served from it; test with mixed-unit and no-unit fixtures | TODO |  | §17, PD-10 | uses the `unit` column of `cce.js`; no new endpoint |
| N14 | N13 | S | Test Cascade value rule: Unit box suggests that code's units with counts (datalist, never auto-filled); note when a code has 2 or more units ("only the chosen unit matches, no conversion"); free text still allowed; UI test | TODO |  | §8, §17 | one UI section |
