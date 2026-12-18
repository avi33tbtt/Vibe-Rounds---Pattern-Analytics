# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C9b | C9a | S | `miner-anomaly.js` part 1b: `rankUnexpected(items, params)`: items are pairs with ready counts; Fisher exact p (`stats.js`), BH-FDR q over all items tested, keep those with abs residual at least `min_residual` and q below `q_max`, rank by abs residual then key, cap at `max_items`; `low_expected` items flagged and listed after the others; tests | TODO |  | §5.2, PD-11 | all thresholds passed in (demo values); the number of items tested is reported; ranked list with counts |
| C9c | C9a | S | `miner-anomaly.js` part 1c: `rareCombinations(items, params)`: both elements common (each at least `min_exposed`) but seen together far less than expected (observed at most `rare_ratio` times expected, expected at least `min_expected`); zero together listed as `never_together`; ranked by expected minus observed, capped; tests | TODO |  | §5.2 | a rare combination is a lead to look at, never a finding; thresholds passed in |
| C9d | C9b, C9c | S | `miner-anomaly.js` part 1d: `applyAnomalyCellRule(item, params, opts)`: small-cell rule (PD-10) on an unexpected or rare item: any of the four cells under 5 shows `<5` in a masked view and hides expected, residual, p, q and the total, which would give the cell away; owner view may pass `mask: false`; test | TODO |  | §5.2, PD-10 | min cell never under 5; same masking idea as `applyCellRule`; rare items with a hidden observed count still listed |
| C9e | C9d | S | `miner-anomaly.js --selftest` and a planted-fixture test: the planted DM2 and HbA1c pair is listed as more often than expected with a hand-checked residual, the no-effect rhinitis and sprain control is not, a never-together pair is listed as rare, the list is capped, the masked view hides small cells | TODO |  | §5.2 | planted fixture in `test/fixtures/planted`; counts from `tools/make-planted.js` data, no new fixture |
| C10 | C9 | S | `miner-anomaly.js` part 2: patient-level outliers (value, interval) on median/MAD; output is "needs investigation", never a finding | TODO |  | §5.2 |  |
| C11 | C4, C6, C8, C10 | M | `run.js` + `pa_run` table: run orchestration, parameters, dataset version, test count, run record; selftest | TODO |  | §5.2, §6 |  |
| C12 | C11 | M | Routes `POST /api/discover`, `GET /api/runs`, `/api/runs/:id`; permission, audit, test | TODO |  | §10 | one endpoint family |
| C13 | C12 | S | Discover tab part 1: batch, kind, scope, parameters with demo-value banner, run and progress | TODO |  | §8 |  |
| C14 | C13 | M | Discover tab part 2: candidates list, evidence card with counts, drill-down to source records, small-cell display | TODO |  | §8 |  |
