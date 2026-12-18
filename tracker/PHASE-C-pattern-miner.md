# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C11a | C0 | S | `run-schema.js`: `pa_run` table (§6 columns; insert at start, one update that sets `n_tests` and `finished_at` once, no delete); FK from `pa_evidence.run_id`; schema step; selftest, test | TODO |  | §6 | like `registry-schema.js` |
| C11b | C0 | S | `run.js` part 1: `DEMO_PARAMS` (§5.2 demo values) and pure `readRunParams(kinds, params)`: kinds association, sequence, temporal, rate, unexpected, rare, outlier; stored params list every threshold and `demo_values` | TODO |  | §5.2 | no defaults hidden in miners; tests |
| C11c | C11a, C11b | S | `run.js` part 2: `startRun` (dataset version per batch via `cce-quality.js` `datasetVersion`), `finishRun(n_tests)`, `getRun`; fake-pool tests, PG test | TODO |  | §5.2, §6 | parameterised SQL; owner is `run_by` |
| C11d | C4, C11b | S | `run.js` part 3: `runAssociation(source, params)`: candidates, counts from an injected `source`, `applyCellRule`, `assocStats`, `adjustRun`, `assignStatus`; returns items and `tests`; planted-fixture test | TODO |  | §5.2 | no database in the runner; counts only |
| C11e | C6, C11b | S | `run.js` part 4: `runSequence(source, params)` on the same pattern (order counts, cell rule, `seqStats`, q across tested pairs, `seqStatus`); tests | TODO |  | §5.2 | planted order test |
| C11f | C7, C8, C11b | S | `run.js` part 5: `runTemporal` and `runRates` (pre/post change, event rate) with injected summaries and each kind's cell rule; tests | TODO |  | §5.2 | anchor and window from params |
| C11g | C9, C10, C11d | S | `run.js` part 6: `runAnomaly`: `rankUnexpected`, `rareCombinations`, `patientOutliers` from the association counts, masked by default; tests | TODO |  | §5.2 | needs investigation, never a finding |
| C11h | C11c, C11d, C11e, C11f, C11g | S | `run.js` part 7 and `--selftest`: `runDiscovery` as a job (chunks, progress n of N, cancel, owner-only masked result), run record start to finish, total test count | TODO |  | §5.2, rule 10 | uses `jobs.js`, `chunked.js` |
| C12 | C11 | M | Routes `POST /api/discover`, `GET /api/runs`, `/api/runs/:id`; permission, audit, test | TODO |  | §10 | one endpoint family |
| C13 | C12 | S | Discover tab part 1: batch, kind, scope, parameters with demo-value banner, run and progress | TODO |  | §8 |  |
| C14 | C13 | M | Discover tab part 2: candidates list, evidence card with counts, drill-down to source records, small-cell display | TODO |  | §8 |  |
