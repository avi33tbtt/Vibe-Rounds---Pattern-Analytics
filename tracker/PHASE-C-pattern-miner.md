# Phase C: Pattern Miner

Status: **LOCKED** (waits for "start phase C"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C0 | B6 | S | `fixtures/planted/`: small synthetic dataset with planted patterns (association, order, anomaly, no-effect pairs) and the expected numbers in `expected.json` | LOCKED |  | §3 Q3 | needed by every miner test |
| C1 | B5 | S | `stats.js`: 2x2 measures, odds ratio and CI, Fisher exact, BH-FDR, sign test, median/MAD; every function checked against hand-computed values | LOCKED |  | §5.2 | pure, no DB |
| C2 | C1 | S | `pattern-def.js`: canonical definition JSON, validator, `definition_hash`, kind-specific schema; test | LOCKED |  | PD-4 |  |
| C3 | C2, C0 | M | `miner-assoc.js` part 1: candidate generation from a chosen code scope; SQL for patient-level 2x2 counts with small-cell rule | LOCKED |  | §5.2 |  |
| C4 | C3 | L | `miner-assoc.js` part 2: statistics, FDR across run, status assignment; planted-fixture test | LOCKED |  | §5.2, PD-11 |  |
| C5 | C2, C0 | M | `miner-seq.js` part 1: first-A-then-first-B within window; counts for before, after, same day, neither | LOCKED |  | §5.2, PD-12 |  |
| C6 | C5, C1 | S | `miner-seq.js` part 2: direction ratio, sign test, status; planted test incl. day-precision ties | LOCKED |  | §5.2 |  |
| C7 | C2, C0 | M | `miner-temporal.js` part 1: pre/post windows around an anchor event for a lab series | LOCKED |  | §5.2 |  |
| C8 | C7 | S | `miner-temporal.js` part 2: event-rate before vs after, usable-time check (70% rule), status | LOCKED |  | §5.2 |  |
| C9 | C3, C0 | M | `miner-anomaly.js` part 1: observed vs expected pairs, rare combinations | LOCKED |  | §5.2 |  |
| C10 | C9 | S | `miner-anomaly.js` part 2: patient-level outliers (value, interval) on median/MAD; output is "needs investigation", never a finding | LOCKED |  | §5.2 |  |
| C11 | C4, C6, C8, C10 | M | `run.js` + `pa_run` table: run orchestration, parameters, dataset version, test count, run record; selftest | LOCKED |  | §5.2, §6 |  |
| C12 | C11 | M | Routes `POST /api/discover`, `GET /api/runs`, `/api/runs/:id`; permission, audit, test | LOCKED |  | §10 | one endpoint family |
| C13 | C12 | S | Discover tab part 1: batch, kind, scope, parameters with demo-value banner, run and progress | LOCKED |  | §8 |  |
| C14 | C13 | M | Discover tab part 2: candidates list, evidence card with counts, drill-down to source records, small-cell display | LOCKED |  | §8 |  |
