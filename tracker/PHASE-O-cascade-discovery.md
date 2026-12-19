# Phase O: Cascade discovery

Status: **OPEN** (waits for "start phase O"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| O2a | M3, C0 | S | `miner-cascade.js` part 1a: pure `episodeSequence(events, params)` for ONE patient: events (element, resource type, t, t_precision) grouped into episodes by `cascade-time.js` groupEpisodes (gap per type), ordered into steps by start; episodes at the same time share one step (a set, never ordered inside); undated and coarse (month or year) episodes counted and reported, never dropped silently; test | TODO |  | CS2, CS3 | PD-25 |
| O2b | O2a | S | `miner-cascade.js` part 1b: `elementPatientCountsQuery(batch, bucket, buckets)` (distinct patients per element, parameterised, `bucketClause`) and pure `keepFrequent(counts, params)`: low-support elements dropped before any sequence is built; masked display; fake-pool tests, PG test skipped without `SMOKE_DATABASE_URL` | TODO |  | CS3 | PD-23, PD-10 |
| O2c | O2b | S | `miner-cascade.js` part 1c: `sequenceRowsQuery(batch, elements, bucket, buckets)` (rows of the kept elements for one bucket, parameterised, SELECT only, ordered by patient) and pure `rowsByPatient(rows)`; no patient id leaves the module; fake-pool tests | TODO |  | CS3 |  |
| O2d | O2a, O2c | S | `miner-cascade.js` part 1d: `buildSequences(db, batch, params, opts)` runs the buckets with `runChunked` (progress, cancel), gives the sequence database (steps only, no patient ids), patient count, undated and coarse counts; planted fixture test; job wiring waits for O4 | TODO |  | CS3 | rule 10 |
| O3 | O2, C1 | M | PrefixSpan with max gap, minimum patients, max length, branching; planted test | TODO |  | CS3 | PD-23 |
| O4 | O3, C11 | S | Cascade runs in `run.js`: parameters, strata, test count, FDR | TODO |  | CS3 |  |
| O5 | O4, C12 | S | Cascade kind in discover routes and Discover tab, Conditions, Observations, Mixed modes | TODO |  | CS3 |  |
| O6 | C1, M3 | S | Numeric change relationships (Spearman, Pearson) with units checked | TODO |  | CS3 |  |
