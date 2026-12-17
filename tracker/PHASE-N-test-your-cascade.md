# Phase N: Test Your Cascade

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| N2a | N1, M3 | S | `cascade-match.js`: pure matcher for one patient: resolve each step to matching episodes (system and code, value rule with unit, min episodes via `groupEpisodes`) and give step times; hand-made events | TODO |  | CS4 | no DB; uses cascade-def.js, cascade-time.js |
| N2b | N2a, M4 | S | `cascade-match.js`: classify each patient as complete, partial (stopped at step k), alternative order, not followed up, or excluded with a reason (cohort missing, unusable dates); tests incl. missing dates, short follow-up | TODO |  | CS4 | same file as N2a; one test file |
| N2c | N2b, C1 | S | `cascade-intervals.js`: time between steps (median, quartiles) from day-precision pairs; coarser dates counted as not measurable, never guessed | TODO |  | CS4 | pure; hand-computed values |
| N2d | N2c, M3, C15 | S | `cascade-test.js`: load one batch (`eventsSql`), run matcher and intervals over all patients, return counts, intervals, exclusion reasons; check against datasets A and B in `expected.json` | TODO |  | CS4 | PostgreSQL test as in cce-pg.test.js |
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
