# Phase O: Cascade discovery

Status: **OPEN** (waits for "start phase O"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| O5a | O4 | S | `miner-cascade.js`: optional `resources` (list of FHIR types) in `elementPatientCountsQuery`, `sequenceRowsQuery` and `buildSequences` (`resource = ANY(value array)`, parameterised, both passes use the same list, so pruning counts match); pure `modeResources(mode)`: conditions = Condition, observations = Observation, mixed = both; unknown mode refused; tests | TODO |  | CS3, PD-22 |  |
| O5b | O5a | S | `run.js` cascade block gets `mode` (demo `mixed`; `conditions`, `observations`, `mixed` only, anything else refused; not under thresholds, a non-demo mode is listed in `changed`); `runCascade` hands `modeResources(mode)` to `source.sequences`; mode in the masked result; tests | TODO |  | CS3, PD-22 |  |
| O5c | O5b | S | `discover-routes.js`: cascade kind through `/api/discover` (mode, gaps and window read by `readRunParams`, audit keeps kinds only), `/api/discover/records` answers NO_DRILLDOWN for cascade (counts only, patient steps stay inside the job); fake-pool route tests, permission and audit checks | TODO |  | CS3 |  |
| O5d | O5c | S | `index.html` Discover tab: Cascade kind (name, order, demo values equal to `DEMO_PARAMS`), mode select (Conditions, Observations, Mixed), optional gap inputs, one summary line of the masked result (cascades found, tested, supported; counts only, cascade views are phase R); `discover-ui` tests | TODO |  | CS3 |  |
| O6 | C1, M3 | S | Numeric change relationships (Spearman, Pearson) with units checked | TODO |  | CS3 |  |
