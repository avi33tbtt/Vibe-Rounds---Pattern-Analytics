# Phase N: Test Your Cascade

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| N1 | C2, M4 | S | `cascade-def.js`: hypothesis definition (2 to 4 steps), validator, hash | TODO |  | CS4 |  |
| N2 | N1, M3, C0 | M | `cascade-test.js`: per-patient step matching; complete, partial, alternative, excluded counts; intervals | TODO |  | CS4 | planted tests incl. missing dates, follow-up |
| N3 | N2, C1 | S | Strength and uncertainty against patients without step 1; small cells; alternative orders | TODO |  | CS4 |  |
| N4 | N3 | S | Route `POST /api/cascade/test`: permission, audit, test | TODO |  | CS4 | add to ROUTE_PERMISSIONS |
| N5 | N4, B8 | M | Test Your Cascade tab: step builder, window, results with denominators and quality | TODO |  | CS4 |  |
| N6 | N5 | S | Supporting and contradicting example patients (signed-in, capped) | TODO |  | CS5 |  |
| N7 | N6, D2 | S | Save a tested cascade as Draft (kind `hypothesis`, "pre-specified") | TODO |  | CS6 |  |
| N8 | N3 | S | Answer state for a tested question (six states) with the reason; table-driven test | TODO |  | §17 | PD-32 |
| N12 | N3 | S | Strata (age band, sex, encounter count, observation length) beside crude; flag disagreement; planted confounder test | TODO |  | §17 | PD-33 |
| N9 | N7, N8, N12, D3 | S | HTML report of one tested question: definition, dataset version, denominators, intervals, state, strata, missingness, limitations | TODO |  | §17 | W5 extends it later |
| N10 | N9 | S | Rerun the saved definition on a second batch; compare direction and size; keep both results | TODO |  | §17 | G and J extend it |
| N11 | N10, C15 | S | Flagship end-to-end test on datasets A and B against `expected.json`; skip without database | TODO |  | §17 | release R1 gate |
