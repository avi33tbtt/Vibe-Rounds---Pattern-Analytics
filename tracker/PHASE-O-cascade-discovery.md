# Phase O: Cascade discovery

Status: **OPEN** (waits for "start phase O"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| O1b | C6, M4 | S | `miner-seq.js`: `outcomeCountsQuery(batch, pair, params)` and `outcomeCountsOf(row)`: SQL counts of the six outcomes of ONE ordered pair from `cce_<batch>` (follow-up = last dated element); fake-pool tests, PG test skipped without `SMOKE_DATABASE_URL` | TODO |  | CS2, CS3 |  |
| O2 | M3, C0 | M | `miner-cascade.js` part 1: ordered episode sequences per patient | TODO |  | CS3 |  |
| O3 | O2, C1 | M | PrefixSpan with max gap, minimum patients, max length, branching; planted test | TODO |  | CS3 | PD-23 |
| O4 | O3, C11 | S | Cascade runs in `run.js`: parameters, strata, test count, FDR | TODO |  | CS3 |  |
| O5 | O4, C12 | S | Cascade kind in discover routes and Discover tab, Conditions, Observations, Mixed modes | TODO |  | CS3 |  |
| O6 | C1, M3 | S | Numeric change relationships (Spearman, Pearson) with units checked | TODO |  | CS3 |  |
