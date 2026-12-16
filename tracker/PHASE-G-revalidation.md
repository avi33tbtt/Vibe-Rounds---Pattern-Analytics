# Phase G: Revalidation

Status: **LOCKED** (waits for "start phase G"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| G1 | D3, C11 | M | `revalidate.js`: recompute a pattern version on another dataset version, classify against the previous run; test on planted fixture (stronger, weaker, gone) | LOCKED |  | §5.4 |  |
| G2 | G1 | S | `pa_revalidation` table, route `POST /api/revalidate`, audit; test that earlier verification rows are unchanged | LOCKED |  | §6, §10 |  |
| G3 | G2 | S | Lifecycle rule for Revalidation Required wired into `lifecycle()`; test | LOCKED |  | §5.3 |  |
| G4 | G3 | S | Revalidate tab: choose patterns and batch, comparison table, re-decide link | LOCKED |  | §8 |  |
