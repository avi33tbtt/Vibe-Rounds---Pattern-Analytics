# Phase M: Cascade event foundation

Status: **LOCKED** (waits for "start phase M"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| M1 | A2 | S | Audit: read `pathways.js`, `case-patterns.js`, import resource list; write `docs/CASCADE-REUSE.md` (copy, adapt or new; which medication and DiagnosticReport resources import) | LOCKED |  | CS1 | header-level map is in CS1; grep then sed |
| M2 | B5, M1 | S | Extend `cce.js` with the missing CS2 fields (family, path, status, start/end, recorded time, quality flags) | LOCKED |  | CS2 |  |
| M3 | M2 | S | Duplicate collapse and DiagnosticReport double-count rule; test with a repeated import | LOCKED |  | CS2 | acceptance test |
| M4 | B4 | S | `cascade-time.js`: windows, max gap, direction, episode grouping, six follow-up outcomes; `--selftest` | LOCKED |  | CS2 | pure, PD-24, PD-25 |
