# Phase B: Data in, contextual elements

Status: **OPEN** (started 2026-12-17). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| B10 | B6 | S | Observation `component` values as their own elements (blood pressure systolic and diastolic); test | TODO |  | §5.1 | without this BP rules see no value |
| B11 | B6 | S | Create or refresh `cce_<batch>` after an import; test on PostgreSQL | TODO |  | §5.1 | the running app does not create the view yet |
| B12 | B4 | S | Fix years 0000 to 0099 in `cce-time.js` (read as 19xx); test | TODO |  | §5.1 |  |
| B8 | B7, B10, B11 | S | Elements tab: dictionary table, time kinds present, missingness | TODO |  | §8 |  |
| B9 | B3, B6 | S | Lab flags from copied `lab-ranges.js` on lab elements (demo ranges labelled) | TODO |  | §5.1 |  |
