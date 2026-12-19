# Phase C: Pattern Miner

Status: **OPEN** (waits for "start phase C"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| C14d | C14c | S | `discover-routes.js` part 3: `POST /api/discover/records` (body: batch, pair, kind, params it was found with): permission `patterns:run`, audit (batch, kind, counts only, never the refs), 400 on a small cell, cap enforced; tests incl. route-permissions and audit-rules | TODO |  | §10 | one endpoint; sync (one capped statement) |
| C14e | C14b, C14d | S | Discover tab part 2c, drill-down: "Show source records" on the evidence card calls `/api/discover/records`; shows resource type and reference as text, the cap, and why a small cell shows none | TODO |  | §8 | text only; no copy of record content |
