# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C7a | C2, C0 | S | `miner-temporal.js` part 1a: pure `patientWindows(anchor, values, params)` for ONE patient: first anchor event (`{ t, kind, precision }`) and lab values (`{ t, kind, precision, value, unit }`); each value is pre, at_anchor (same day), post, outside (beyond `window_days`), no_time, kind_mismatch, too_coarse or unit_mismatch (units never converted); pre = latest value before, post = earliest after; selftest, tests | TODO |  | §5.2, PD-12 | day precision as `miner-seq.js` (reuse `dayNumber`); `window_days` is a parameter, no default; no value is dropped without a count |
| C7b | C7a | S | `miner-temporal.js` part 1b: pure `changeSummary(pairs, params)` over patients with both a pre and a post value: n pairs, median change (post minus pre), quartiles, up, down and unchanged counts, exact sign test p (`stats.js`); patients with only pre, only post or neither counted; tests with hand-checked numbers | TODO |  | §5.2 | crude, unadjusted, descriptive of this dataset (PD-9); ties (no change) left out of the sign test |
| C7c | C7b | S | `miner-temporal.js` part 1c: `temporalQuery(batch, anchor, lab, params)`: parameterised SELECT over `cce_<batch>` that works out per patient pre and post inside the database and returns only aggregates (n pairs, median change, quartiles, up, down, unchanged, the left-out counts); fake-pool tests; PG test skipped without `SMOKE_DATABASE_URL` | TODO |  | §5.2, PD-12 | no patient id, date or value leaves the database; read-only pool; SQL result must agree with `patientWindows` plus `changeSummary` on one small fixture |
| C7d | C7c | S | `miner-temporal.js` part 1d: `applyTemporalCellRule(summary, params, opts)`: small-cell rule (PD-10) on n pairs, up, down and unchanged; `insufficient_data` when pairs are under the minimum; masked counts, no median or quartiles shown in a masked view when a count is hidden; test | TODO |  | §5.2, PD-10 | min cell never under 5; same masking idea as `applyOrderCellRule` |
| C8 | C7 | S | `miner-temporal.js` part 2: event-rate before vs after, usable-time check (70% rule), status | TODO |  | §5.2 |  |
| C9 | C3, C0 | M | `miner-anomaly.js` part 1: observed vs expected pairs, rare combinations | TODO |  | §5.2 |  |
| C10 | C9 | S | `miner-anomaly.js` part 2: patient-level outliers (value, interval) on median/MAD; output is "needs investigation", never a finding | TODO |  | §5.2 |  |
| C11 | C4, C6, C8, C10 | M | `run.js` + `pa_run` table: run orchestration, parameters, dataset version, test count, run record; selftest | TODO |  | §5.2, §6 |  |
| C12 | C11 | M | Routes `POST /api/discover`, `GET /api/runs`, `/api/runs/:id`; permission, audit, test | TODO |  | §10 | one endpoint family |
| C13 | C12 | S | Discover tab part 1: batch, kind, scope, parameters with demo-value banner, run and progress | TODO |  | §8 |  |
| C14 | C13 | M | Discover tab part 2: candidates list, evidence card with counts, drill-down to source records, small-cell display | TODO |  | §8 |  |
