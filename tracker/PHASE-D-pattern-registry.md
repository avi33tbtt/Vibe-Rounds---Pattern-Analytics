# Phase D: Pattern Registry

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| D2a | D1 | S | `registry.js` `saveDraft(db, candidate, user)`: new pattern, version 1, status Draft, hash from `hypothesisHash`; one transaction; PostgreSQL test | TODO |  | PD-4 |  |
| D2b | D2a | S | `saveDraft` for an existing pattern id: different hash = new version, `current_version` raised; test version numbers and rollback on failure | TODO |  | PD-4 |  |
| D2c | D2b | S | `saveDraft` same hash = no new version, attach one `pa_evidence` row only; evidence inserted with every save; test | TODO |  | PD-4, PD-7 |  |
| D3 | D2 | S | `registry.js` part 2: list, get, filters; lifecycle label function `lifecycle()` per §5.3 with a table-driven test of every state | TODO |  | §5.3 |  |
| D4 | D3, C12 | S | Routes `POST/GET /api/patterns`; permission, audit, test | LOCKED |  | §10 |  |
| D5 | D4, C14 | S | "Save as Draft" and "save all that pass" in Discover | LOCKED |  | §8 |  |
| D6 | D4 | M | Registry tab part 1: table, filters, status chips (three statuses side by side, not merged) | LOCKED |  | §8 |  |
| D7 | D6 | M | Registry tab part 2: pattern page (definition, evidence runs, version list) | LOCKED |  | §8 |  |
| D8 | D7 | S | Provenance block on the pattern page: dataset and version, algorithm and parameters, first and last discovery, supporting statistics | LOCKED |  | PD-7 |  |
| D9 | D7 | S | Registry export to JSON and CSV (patterns, statuses, no patient data) | LOCKED |  | §6 |  |
