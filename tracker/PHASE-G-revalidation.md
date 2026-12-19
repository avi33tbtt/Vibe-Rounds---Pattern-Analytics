# Phase G: Revalidation

Status: **OPEN** (waits for "start phase G"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| G1b | D3, C11 | S | `revalidate.js` part 2, `recompute(db, batch, definition)` for association and sequence definitions: one pattern version recomputed on a batch with the existing counts, cell rule, stats and status helpers; returns an evidence-shaped masked result; fake-db tests | TODO |  | §5.4 |  |
| G1c | G1b | S | `revalidate.js` part 3, `recompute` for anomaly (pair mode) and temporal definitions with the existing miner helpers; a definition kind with no recompute is refused with a plain code; fake-db tests | TODO |  | §5.4 |  |
| G1d | G1a, G1c | S | `revalidate.js` part 4, `revalidateVersion(db, pattern, previousEvidence, batch)`: recompute, classify, return `{ evidence, classification, delta }`; writes nothing (G2 stores it); runs inside a job, never a request; planted fixture test: stronger, weaker, gone | TODO |  | §5.4 |  |
| G2 | G1 | S | `pa_revalidation` table, route `POST /api/revalidate`, audit; test that earlier verification rows are unchanged | TODO |  | §6, §10 |  |
| G3 | G2 | S | Lifecycle rule for Revalidation Required wired into `lifecycle()`; test | TODO |  | §5.3 |  |
| G4 | G3 | S | Revalidate tab: choose patterns and batch, comparison table, re-decide link | TODO |  | §8 |  |
