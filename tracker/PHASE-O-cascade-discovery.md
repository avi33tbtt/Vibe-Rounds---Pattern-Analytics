# Phase O: Cascade discovery

Status: **OPEN** (waits for "start phase O"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| O6c | M3 | S | `miner-numeric.js`: `numericQuery(batch, anchor, labA, labB, params)` (one parameterised SELECT over `cce_<batch>`: per patient pre and post of each lab as in `temporalQuery`, units equal to the run's, ranks and `corr` in the database, one row of aggregates only: counts, Pearson r, Spearman r) and `numericSummaryOf(row)` (checks the row, p and Fisher interval from r and n with the O6 code, `relation` shape); tests with a fake pool | TODO |  | CS3 |  |
| O6d | O6c | S | `run.js` numeric kind: SPEC block (`window_days`, `min_pairs`, `q_max`, `r_min`, data-specific `unit_a`, `unit_b`), `runNumeric(source, params, opts)` (cell rule, BH q over the tested targets, status from q and r), result shape, tests with a fake source | TODO |  | CS3 |  |
| O6e | O6d | S | `run-source.js` `numeric` method (read-only pool, `numericQuery`), `runDiscovery` numeric group, progress and cancel, tests | TODO |  | CS3 |  |
| O6f | O6e | S | `discover-routes.js` `targets.numeric` (two labs and an anchor) and the Discover tab pickers, units, one summary line; route and `discover-ui` tests | TODO |  | CS3 |  |
