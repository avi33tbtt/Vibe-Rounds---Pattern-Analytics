# Phase I-cases: De-identified case sharing

Status: **LOCKED** (waits for "start phase I-cases"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| I8 | I7 | S | `deid.js`: per-package random keys, per-patient date shift (intervals preserved), age coarsening, drop free text and extensions; `--selftest` incl. interval preservation | LOCKED |  | PD-15 |  |
| I9 | I8 | S | `kanon.js`: quasi-identifier k-anonymity check, refuse export below k (default 5); planted rare-combination test | LOCKED |  | PD-15 |  |
| I10 | I9 | L | `share-cases.js`: select cases supporting the pattern (cap), build timelines; `pa_governance` row required; gates `SHARE_CASES_ENABLED`, attestation, `patterns:share-cases`; audit; test of every refusal path | LOCKED |  | §7, PD-14 | safety test |
| I11 | I10 | M | Share tab part 3: mode 3 with governance form and warnings; mode 4 shown as "not available" | LOCKED |  | §8 |  |
