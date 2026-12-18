# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C3a | C2, C0 | S | `miner-assoc.js` part 1a: pure candidate generation from a chosen code scope (all pairs or within code groups), ordered and capped, with the minimum-exposed pre-filter parameter; selftest and test | TODO |  | §5.2 | no SQL here; parameters are demo values passed in |
| C3b | C3a | S | `miner-assoc.js` part 1b: parameterised read-only SQL for patient-level 2x2 counts of one pair (patients, not events; scoped read-only view); fake-pool test of the SQL shape and a PG test if available | TODO |  | §5.2 | counts only, no patient ids returned |
| C3c | C3b | S | `miner-assoc.js` part 1c: small-cell rule on the counts (minimum exposed patients, minimum cell 5; hidden cells give `insufficient_data` and no effect sizes); test | TODO |  | §5.2, PD-10 | reuse `MIN_CELL` from `cascade-strength.js` |
| C4 | C3 | L | `miner-assoc.js` part 2: statistics, FDR across run, status assignment; planted-fixture test | TODO |  | §5.2, PD-11 |  |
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
