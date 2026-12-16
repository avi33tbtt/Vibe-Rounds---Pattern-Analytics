# Phase D: Pattern Registry

Status: **LOCKED** (waits for "start phase D"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| D1 | C2 | S | `pa_pattern`, `pa_pattern_version`, `pa_evidence` tables, `PAT-` sequence; append-only triggers; test (UPDATE and DELETE rejected) | LOCKED |  | §6, PD-4, PD-7 |  |
| D2 | D1 | M | `registry.js` part 1: save candidate as Draft (new pattern or new version when hash differs; same hash = attach evidence only) | LOCKED |  | PD-4 |  |
| D3 | D2 | S | `registry.js` part 2: list, get, filters; lifecycle label function `lifecycle()` per §5.3 with a table-driven test of every state | LOCKED |  | §5.3 |  |
| D4 | D3, C12 | S | Routes `POST/GET /api/patterns`; permission, audit, test | LOCKED |  | §10 |  |
| D5 | D4, C14 | S | "Save as Draft" and "save all that pass" in Discover | LOCKED |  | §8 |  |
| D6 | D4 | M | Registry tab part 1: table, filters, status chips (three statuses side by side, not merged) | LOCKED |  | §8 |  |
| D7 | D6 | M | Registry tab part 2: pattern page (definition, evidence runs, version list) | LOCKED |  | §8 |  |
| D8 | D7 | S | Provenance block on the pattern page: dataset and version, algorithm and parameters, first and last discovery, supporting statistics | LOCKED |  | PD-7 |  |
| D9 | D7 | S | Registry export to JSON and CSV (patterns, statuses, no patient data) | LOCKED |  | §6 |  |
