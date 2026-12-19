# Phase D: Pattern Registry

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| D5 | D4, C14 | S | "Save as Draft" and "save all that pass" in Discover | TODO |  | §8 |  |
| D6a | D4 | S | `registry.js` listPatterns: add `ai_status` and `human_status` per current version beside `lifecycle` and `stat_status` (separate, never merged; from the reviews loader); test | TODO |  | §8 |  |
| D6b | D4 | S | Registry tab part 1a, table: load `GET /api/patterns`, rows with id, title, kind, version, lifecycle label (textContent only); empty, loading and error states; UI test | TODO |  | §8 |  |
| D6c | D6a, D6b | S | Registry tab part 1b, status chips: statistical, AI and human status as three separate chips per row, side by side, never merged; UI test | TODO |  | §8 |  |
| D6d | D6b | S | Registry tab part 1c, filters: kind, lifecycle label, title text, paging (limit, offset) passed to `GET /api/patterns`; UI test | TODO |  | §8 |  |
| D7 | D6 | M | Registry tab part 2: pattern page (definition, evidence runs, version list) | TODO |  | §8 |  |
| D8 | D7 | S | Provenance block on the pattern page: dataset and version, algorithm and parameters, first and last discovery, supporting statistics | TODO |  | PD-7 |  |
| D9 | D7 | S | Registry export to JSON and CSV (patterns, statuses, no patient data) | TODO |  | §6 |  |
