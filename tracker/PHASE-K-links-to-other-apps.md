# Phase K: Links to other apps

Status: **LOCKED** (waits for "start phase K"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| K1 | D7 | S | Open an example patient from a pattern in the Case app (copy `case-handoff-link.js`, at most 20 ids); test | LOCKED |  | §4.2 |  |
| K2 | D3 | M | Export a pattern definition as a Pattern Builder block tree for the cohort app (one direction, file) | LOCKED |  | §4.2 | check block catalog first |
| K3 | D9 | M | Export verified patterns as a library package for the Marketplace / CCIS (draft status kept, demo labels kept) | LOCKED |  |  | only after the CCIS contract is read (row J0 in the Case app) |
