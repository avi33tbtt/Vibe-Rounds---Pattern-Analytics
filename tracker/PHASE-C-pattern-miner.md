# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C4a | C3c | S | `miner-assoc.js` part 2a: `assocStats(cells)` for one ready pair: support, confidence, lift, odds ratio with 95% CI (Woolf, Haldane) and Fisher exact p when any cell is under 10 (otherwise the normal-approximation p of the log odds ratio, stated); pure; hand-checked test | TODO |  | §5.2 | reuse `stats.js`; refuse cells from a pair that is not ready |
| C4b | C4a | S | `miner-assoc.js` part 2b: `adjustRun(results)`: number of tests, BH-FDR q across the pairs that were tested (insufficient_data pairs are counted as not tested and listed), input order kept; test | TODO |  | §5.2, PD-11 | the test count is stored with the run |
| C4c | C4b | S | `miner-assoc.js` part 2c: `assignStatus(result, params)`: supported (q below q_max and lift at or above lift_min or at or below lift_max), weak, unsupported, insufficient_data, from run parameters only; test of every branch | TODO |  | §5.2, PD-9, PD-11 | association only, never causal wording |
| C4d | C4c | S | `test/miner-assoc-planted.test.js`: candidates, counts from the planted fixture bundle, stats, q and status against `expected.json` (planted, order, no-effect and small-cell pairs) | TODO |  | §3 Q3 | counts built in memory from the fixture; no database |
| C5 | C2, C0 | M | `miner-seq.js` part 1: first-A-then-first-B within window; counts for before, after, same day, neither | TODO |  | §5.2, PD-12 |  |
| C6 | C5, C1 | S | `miner-seq.js` part 2: direction ratio, sign test, status; planted test incl. day-precision ties | TODO |  | §5.2 |  |
| C7 | C2, C0 | M | `miner-temporal.js` part 1: pre/post windows around an anchor event for a lab series | TODO |  | §5.2 |  |
| C8 | C7 | S | `miner-temporal.js` part 2: event-rate before vs after, usable-time check (70% rule), status | TODO |  | §5.2 |  |
| C9 | C3, C0 | M | `miner-anomaly.js` part 1: observed vs expected pairs, rare combinations | TODO |  | §5.2 |  |
| C10 | C9 | S | `miner-anomaly.js` part 2: patient-level outliers (value, interval) on median/MAD; output is "needs investigation", never a finding | TODO |  | §5.2 |  |
| C11 | C4, C6, C8, C10 | M | `run.js` + `pa_run` table: run orchestration, parameters, dataset version, test count, run record; selftest | TODO |  | §5.2, §6 |  |
| C12 | C11 | M | Routes `POST /api/discover`, `GET /api/runs`, `/api/runs/:id`; permission, audit, test | TODO |  | §10 | one endpoint family |
| C13 | C12 | S | Discover tab part 1: batch, kind, scope, parameters with demo-value banner, run and progress | TODO |  | §8 |  |
| C14 | C13 | M | Discover tab part 2: candidates list, evidence card with counts, drill-down to source records, small-cell display | TODO |  | §8 |  |
