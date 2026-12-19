# Phase O: Cascade discovery

Status: **OPEN** (waits for "start phase O"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| O4a | O3 | S | `run.js` part A: a `cascade` kind in `SPEC`, `DEMO_PARAMS` and `readRunParams`: `min_patients`, `max_length`, optional `min_gap_days` and `max_gap_days`, `window_days`, `max_patterns`, `min_cell` (never under 5), `q_max`; typos and out-of-range refused, shown in the demo-value banner; no miner hard-codes a value; tests | TODO |  | CS3 | PD-23, PD-10 |
| O4b | O4a | S | `run.js` part B: `runCascade(source, params, opts)` mining step: `source.sequences()` (the `buildSequences` result, owner pool, chunked and cancellable) then `prefixSpan` then `cascadeTree`; items are the cascades (length 2 or more); the cell rule (PD-10) and the test count `tests` = cascades that pass it (the m for the run); masked by default, no patient ids; planted obesity, HTN, CKD test, noise not chained | TODO |  | CS3, CS7 | PD-9, PD-10 |
| O4c | O4b | S | `run.js` part C: each tested cascade gets its crude table: `source.cascadeTable(steps, params)` (the `testBatchChunked` of `cascade-test.js` per cascade, then `cascade-strength.js` `strength`), then BH q across the tested cascades (`adjustRun`, FDR) and a status from `q_max` (PD-9: association, never a cause); hidden cells hide what rests on them; fake-source tests incl. q over the right m | TODO |  | CS3, CS4 | PD-9, PD-10, PD-11 |
| O4d | O4c | S | `run.js` part D: strata beside the crude result of each tested cascade (`cascade-strata.js` `stratify`: age band, sex, encounters, observation length), `source.cascadeStrata`; strata disagreeing with the crude direction listed; small strata masked; tests | TODO |  | CS3, CS5 | PD-33, PD-10 |
| O4e | O4d | S | `run.js` part E and `--selftest`: `cascade` group in `GROUPS`, `RUNNERS` and `discoveryTotal` of `runDiscovery` (progress n of N, cancel, owner-only masked result, `tests` added to `n_tests`), `makeRunSource` gets `sequences`, `cascadeTable`, `cascadeStrata` (`run-source.js`); fake-pool tests | TODO |  | CS3, rule 10 | PD-23 |
| O5 | O4, C12 | S | Cascade kind in discover routes and Discover tab, Conditions, Observations, Mixed modes | TODO |  | CS3 |  |
| O6 | C1, M3 | S | Numeric change relationships (Spearman, Pearson) with units checked | TODO |  | CS3 |  |
