# Phase H: Relationships

Status: **LOCKED** (waits for "start phase H"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| H1 | D3 | M | `pa_relation` table and `relations.js`: suggest edges (co_occurs, refines using the terminology hierarchy, precedes chains, contradicts); test | LOCKED |  | §5.6 |  |
| H2 | H1 | S | Routes `GET/POST /api/relations` (confirm, dismiss, add manual); permission, audit, test | LOCKED |  | §10 |  |
| H3 | H2 | S | Relationships tab: list and pattern-page section | LOCKED |  | §8 |  |
| H4 | H3 | M | SVG graph (no dependency), keyboard focus and text alternative | LOCKED |  | §8 |  |
