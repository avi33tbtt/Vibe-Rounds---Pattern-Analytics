# Phase F: Human review

Status: **OPEN** (waits for "start phase F"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| F1 | D3 | S | `pa_review_human` table, `human-review.js`: append decision, pin to version and evidence id, second-reviewer rule (PD-18), test | TODO |  | §6, PD-7 |  |
| F2 | F1 | S | Route `POST /api/patterns/:id/human-review`, permission `patterns:review`, audit, test | TODO |  | §10 |  |
| F3 | F2 | M | Review form: evidence summary, AI assessment shown separately, limitations tick, decision, note | TODO |  | §8 |  |
| F4 | F3 | S | Review timeline on the pattern page (human and AI rows, never edited); "not a regulatory approval" line (PD-8) | TODO |  | §8, PD-8 |  |
| F5 | F1 | S | Status vocabulary check: no UI text or API field can show Human Verified without reviewer, time, version, run id; static check test | TODO |  | §5.3 | safety test |
