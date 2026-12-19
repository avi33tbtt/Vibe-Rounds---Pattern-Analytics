# Phase O: Cascade discovery

Status: **OPEN** (waits for "start phase O"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| O3b | O3a | S | `miner-cascade.js` part 2b: pure `prefixSpan(sequences, params)` written in the repo: frequent ordered patterns by DISTINCT patients (`min_patients`, never under 5, PD-10), `max_length` (demo 4), low support pruned at every extension, order only (no gap yet), repeated elements allowed (A then A); every pattern `{ pattern, patients }`; test against `holds` on a small fixture | TODO |  | CS3 | PD-23, PD-10 |
| O3c | O3b | S | `miner-cascade.js` part 2c: `prefixSpan` takes `max_gap_days` and `min_gap_days`: the projection keeps every end position of a pattern in a patient (the earliest alone is not enough with a gap); counts equal `holds` patient by patient on a fixture with gaps, a late match after a broken early one, and equal times | TODO |  | CS3 | PD-23 |
| O3d | O3c | S | `miner-cascade.js` part 2d: `cascadeTree(patterns)`: branching (one prefix, several frequent continuations), shared sub-sequences, pattern ids, parent links, `max_patterns` cap with a `truncated` flag, masked counts; planted test obesity then HTN then CKD found as a three-step cascade, no-effect elements not chained | TODO |  | CS3, CS7 | PD-23, PD-9 |
| O4 | O3, C11 | S | Cascade runs in `run.js`: parameters, strata, test count, FDR | TODO |  | CS3 |  |
| O5 | O4, C12 | S | Cascade kind in discover routes and Discover tab, Conditions, Observations, Mixed modes | TODO |  | CS3 |  |
| O6 | C1, M3 | S | Numeric change relationships (Spearman, Pearson) with units checked | TODO |  | CS3 |  |
