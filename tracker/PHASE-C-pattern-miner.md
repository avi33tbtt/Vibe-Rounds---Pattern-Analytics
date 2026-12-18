# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C8b | C7 | S | `miner-temporal.js` part 2b: `rateQuery(batch, anchor, event, params)`: one parameterised SELECT over `cce_<batch>` doing `eventWindows` + `eventRates` in the database, aggregates only (exposed, usable, no_anchor, events pre and post, up, down, tied); fake-pool tests; PG test (skipped without `SMOKE_DATABASE_URL`) must agree with the JS on one fixture | TODO |  | §5.2, PD-12 | same shape as C7c; no patient id, date or value leaves the database; read-only pool |
| C8c | C8b | S | `miner-temporal.js` part 2c: `applyRateCellRule(result, params, opts)`: small-cell rule (PD-10) on exposed, usable, up, down, tied and event counts; `insufficient_data` under the minimum usable patients; masked view hides the totals, rates, ratio and p with any hidden count | TODO |  | §5.2, PD-10 | same idea as `applyTemporalCellRule`; min cell never under 5 |
| C9 | C3, C0 | M | `miner-anomaly.js` part 1: observed vs expected pairs, rare combinations | TODO |  | §5.2 |  |
| C10 | C9 | S | `miner-anomaly.js` part 2: patient-level outliers (value, interval) on median/MAD; output is "needs investigation", never a finding | TODO |  | §5.2 |  |
| C11 | C4, C6, C8, C10 | M | `run.js` + `pa_run` table: run orchestration, parameters, dataset version, test count, run record; selftest | TODO |  | §5.2, §6 |  |
| C12 | C11 | M | Routes `POST /api/discover`, `GET /api/runs`, `/api/runs/:id`; permission, audit, test | TODO |  | §10 | one endpoint family |
| C13 | C12 | S | Discover tab part 1: batch, kind, scope, parameters with demo-value banner, run and progress | TODO |  | §8 |  |
| C14 | C13 | M | Discover tab part 2: candidates list, evidence card with counts, drill-down to source records, small-cell display | TODO |  | §8 |  |
