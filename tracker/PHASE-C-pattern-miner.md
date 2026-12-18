# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C5a | C2, C0 | S | `miner-seq.js` part 1a: pure `classifyOrder(firstA, firstB, params)` for ONE patient (each `{ t, kind, precision }` or null) into `a_then_b`, `b_then_a`, `same_day`, `neither` (outside window `window_days`), `no_time` (a missing time), `kind_mismatch` or `too_coarse` (precision coarser than day); `tallyOrder(list)`; selftest; test of every branch | TODO |  | §5.2, PD-12 | day precision: same calendar day is `same_day`, never before; kinds never merged; window is a parameter, no default |
| C5b | C5a | S | `miner-seq.js` part 1b: `seqCountsQuery(batch, pair, params)`: parameterised SELECT over `cce_<batch>` giving the six counts of ONE pair (patients, never events; first A and first B per patient, same rules as C5a, kind carried); `seqCountsOf(row)`; fake-pool tests, PG test skipped without `SMOKE_DATABASE_URL` | TODO |  | §5.2, PD-12 | counts only leave the database; read-only pool; SQL result must agree with `classifyOrder` on the same small fixture |
| C5c | C5b | S | `miner-seq.js` part 1c: `applyOrderCellRule(counts, params, opts)`: small-cell rule (PD-10) on the ordered counts, masked table, no total when a cell is hidden, `insufficient_data`; reports `no_time` share; test | TODO |  | §5.2, PD-10 | min cell never under 5; same masking as `applyCellRule` |
| C6 | C5, C1 | S | `miner-seq.js` part 2: direction ratio, sign test, status; planted test incl. day-precision ties | TODO |  | §5.2 |  |
| C7 | C2, C0 | M | `miner-temporal.js` part 1: pre/post windows around an anchor event for a lab series | TODO |  | §5.2 |  |
| C8 | C7 | S | `miner-temporal.js` part 2: event-rate before vs after, usable-time check (70% rule), status | TODO |  | §5.2 |  |
| C9 | C3, C0 | M | `miner-anomaly.js` part 1: observed vs expected pairs, rare combinations | TODO |  | §5.2 |  |
| C10 | C9 | S | `miner-anomaly.js` part 2: patient-level outliers (value, interval) on median/MAD; output is "needs investigation", never a finding | TODO |  | §5.2 |  |
| C11 | C4, C6, C8, C10 | M | `run.js` + `pa_run` table: run orchestration, parameters, dataset version, test count, run record; selftest | TODO |  | §5.2, §6 |  |
| C12 | C11 | M | Routes `POST /api/discover`, `GET /api/runs`, `/api/runs/:id`; permission, audit, test | TODO |  | §10 | one endpoint family |
| C13 | C12 | S | Discover tab part 1: batch, kind, scope, parameters with demo-value banner, run and progress | TODO |  | §8 |  |
| C14 | C13 | M | Discover tab part 2: candidates list, evidence card with counts, drill-down to source records, small-cell display | TODO |  | §8 |  |
