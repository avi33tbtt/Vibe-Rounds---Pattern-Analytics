# Phase N: Test Your Cascade

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| N5a | N4, B8 | S | Test Your Cascade tab shell in `index.html`: tab and panel, batch picker (reuse `/api/elements/batches`), cohort requirement and ordered step builder (2 to 4 steps: code, optional value rule, minimum episodes); no run yet | TODO |  | CS4 | one UI section; the page test that counts sections (ten) is updated |
| N5b | N5a | S | Same tab: window, maximum step gap, age and sex inputs; build the hypothesis object and check it with the same rules as `cascade-def.js` (copy, no new route); show the plain wording and the "pre-specified" label | TODO |  | CS4 | client-side only; test with `vm` as in elements-ui.test.js |
| N5c | N5b | S | Same tab: Run button calling `POST /api/cascade/test`; show eligible, exclusion reasons and the class counts with denominators; `<5` shown as is; errors in plain words | TODO |  | CS4 | stub fetch in the test |
| N5d | N5c | S | Same tab: time between steps, strength table with limitations, alternative orders side by side, and the batch data-quality report (reuse the missingness already served by `/api/elements`) | TODO |  | CS4 | wording: association, not cause |
| N6 | N5 | S | Supporting and contradicting example patients (signed-in, capped) | TODO |  | CS5 |  |
| N7 | N6, D2 | S | Save a tested cascade as Draft (kind `hypothesis`, "pre-specified") | TODO |  | CS6 |  |
| N8 | N3 | S | Answer state for a tested question (six states) with the reason; table-driven test | TODO |  | §17 | PD-32 |
| N12 | N3 | S | Strata (age band, sex, encounter count, observation length) beside crude; flag disagreement; planted confounder test | TODO |  | §17 | PD-33 |
| N9 | N7, N8, N12, D3 | S | HTML report of one tested question: definition, dataset version, denominators, intervals, state, strata, missingness, limitations | TODO |  | §17 | W5 extends it later |
| N10 | N9 | S | Rerun the saved definition on a second batch; compare direction and size; keep both results | TODO |  | §17 | G and J extend it |
| N11 | N10, C15 | S | Flagship end-to-end test on datasets A and B against `expected.json`; skip without database | TODO |  | §17 | release R1 gate |
