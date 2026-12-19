# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C12c | C12a, C12b | S | `discover-routes.js` part 1: `POST /api/discover` (body: batch, kinds, params, targets, scope; `readRunParams` refuses typos): permission `patterns:run`, audit details (batch, kinds, demo_values), busy map, `jobs.create`, `runDiscovery` not awaited (the outlier target `targets.outlier` = `{ lab }` or `{ from, to }` goes to `makeRunSource(db, batch, { outlier })`), `202 job_id`, 429 at the job limit; register in `server.js`; tests (the result comes from `GET /api/jobs/:id`) | TODO |  | §10 | one endpoint |
| C12d | C12c | S | `discover-routes.js` part 2 and `run.js` `listRuns`: `GET /api/runs` (newest first, limit, who ran it) and `GET /api/runs/:id` (the stored record: batches, dataset version, parameters, n_tests, times; no results); `app:access`; audit; tests incl. route-permissions and audit-rules | TODO |  | §10 | read-only family |
| C13 | C12 | S | Discover tab part 1: batch, kind, scope, parameters with demo-value banner, run and progress | TODO |  | §8 |  |
| C14 | C13 | M | Discover tab part 2: candidates list, evidence card with counts, drill-down to source records, small-cell display | TODO |  | §8 |  |
