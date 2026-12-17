# Phase M: Cascade event foundation

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| M1 | A2 | S | Audit: read `pathways.js`, `case-patterns.js`, import resource list; write `docs/CASCADE-REUSE.md` (copy, adapt or new; which medication and DiagnosticReport resources import) | TODO |  | CS1 | header-level map is in CS1; grep then sed |
| M2 | B5, M1 | S | Extend `cce.js` with the missing CS2 fields (family, path, status, start/end, recorded time, quality flags) | TODO |  | CS2 |  |
| M3 | M2 | S | Duplicate collapse and DiagnosticReport double-count rule; test with a repeated import | TODO |  | CS2 | acceptance test |
| M4 | B4 | S | `cascade-time.js`: windows, max gap, direction, episode grouping, six follow-up outcomes; `--selftest` | TODO |  | CS2 | pure, PD-24, PD-25 |
| C0 | B6 | S | `fixtures/planted/`: small synthetic dataset with planted patterns (association, order, anomaly, no-effect pairs) and the expected numbers in `expected.json` | TODO |  | §3 Q3 | needed by every miner test |
| C1 | B5 | S | `stats.js`: 2x2 measures, odds ratio and CI, Fisher exact, BH-FDR, sign test, median/MAD; every function checked against hand-computed values | TODO |  | §5.2 | pure, no DB |
| C2 | C1 | S | `pattern-def.js`: canonical definition JSON, validator, `definition_hash`, kind-specific schema; test | TODO |  | PD-4 |  |
| C15 | C0 | S | Seeded synthetic generator for datasets A and B with the §17 planted answers in `expected.json`; test | TODO |  | §17 | flagship data |
