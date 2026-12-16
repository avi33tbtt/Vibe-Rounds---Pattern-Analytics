# Phase F: Human review

Status: **LOCKED** (waits for "start phase F"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| F1 | D3 | S | `pa_review_human` table, `human-review.js`: append decision, pin to version and evidence id, second-reviewer rule (PD-18), test | LOCKED |  | §6, PD-7 |  |
| F2 | F1 | S | Route `POST /api/patterns/:id/human-review`, permission `patterns:review`, audit, test | LOCKED |  | §10 |  |
| F3 | F2 | M | Review form: evidence summary, AI assessment shown separately, limitations tick, decision, note | LOCKED |  | §8 |  |
| F4 | F3 | S | Review timeline on the pattern page (human and AI rows, never edited); "not a regulatory approval" line (PD-8) | LOCKED |  | §8, PD-8 |  |
| F5 | F1 | S | Status vocabulary check: no UI text or API field can show Human Verified without reviewer, time, version, run id; static check test | LOCKED |  | §5.3 | safety test |
