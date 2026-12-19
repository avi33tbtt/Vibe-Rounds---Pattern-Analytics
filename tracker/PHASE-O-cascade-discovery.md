# Phase O: Cascade discovery

Status: **OPEN** (waits for "start phase O"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| O4d | O4c | S | `run.js` part D: strata beside the crude result of each tested cascade (`cascade-strata.js` `stratify`: age band, sex, encounters, observation length), `source.cascadeStrata`; strata disagreeing with the crude direction listed; small strata masked; tests | TODO |  | CS3, CS5 | PD-33, PD-10 |
| O4e | O4d | S | `run.js` part E and `--selftest`: `cascade` group in `GROUPS`, `RUNNERS` and `discoveryTotal` of `runDiscovery` (progress n of N, cancel, owner-only masked result, `tests` added to `n_tests`), `makeRunSource` gets `sequences`, `cascadeTable`, `cascadeStrata` (`run-source.js`); fake-pool tests | TODO |  | CS3, rule 10 | PD-23 |
| O5 | O4, C12 | S | Cascade kind in discover routes and Discover tab, Conditions, Observations, Mixed modes | TODO |  | CS3 |  |
| O6 | C1, M3 | S | Numeric change relationships (Spearman, Pearson) with units checked | TODO |  | CS3 |  |
