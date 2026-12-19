# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C14a | C13 | S | Discover tab part 2a, candidates list: `window.discoverResult` (masked, counts only) as one list per kind group (association, sequence, temporal, rate, anomaly leads) with element names from the dictionary, status, q-value, counts; best q first, top 50 with show all; small-cell display (`<5`, hidden numbers shown as hidden, never as 0); no new endpoint | TODO |  | §8, PD-10 | text only (`textContent`); one UI section |
| C14b | C14a | S | Discover tab part 2b, evidence card: click a candidate for its counts (2x2 table, order counts, change summary or rates, as the kind gives them), effect numbers, status and reasons, the parameters used (demo-value flag) and the run id; masked values stay masked; no new endpoint | TODO |  | §8, PD-10, PD-9 | order and difference only, no cause wording |
| C14c | C12a | S | `drill.js` `sampleRefs(db, batch, pair, opts)`: a capped list (default 20, at most 50) of `{ resource, source_ref }` for patients who have the pair (association, sequence, unexpected, rare); read-only pool, one parameterised SELECT; refused when any cell of the pair is under 5 (PD-10); no patient id, no date, no value; fake-pool tests | TODO |  | §6 sample_refs, PD-10 | temporal, rate and outlier have no drill-down (counts only); owner to confirm |
| C14d | C14c | S | `discover-routes.js` part 3: `POST /api/discover/records` (body: batch, pair, kind, params it was found with): permission `patterns:run`, audit (batch, kind, counts only, never the refs), 400 on a small cell, cap enforced; tests incl. route-permissions and audit-rules | TODO |  | §10 | one endpoint; sync (one capped statement) |
| C14e | C14b, C14d | S | Discover tab part 2c, drill-down: "Show source records" on the evidence card calls `/api/discover/records`; shows resource type and reference as text, the cap, and why a small cell shows none | TODO |  | §8 | text only; no copy of record content |
