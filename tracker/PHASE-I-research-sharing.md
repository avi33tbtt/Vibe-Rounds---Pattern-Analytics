# Phase I: Research sharing

Status: **LOCKED** (waits for "start phase I"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| I1 | D3 | S | `share-manifest.js`: manifest builder, SHA-256 per file, mode rules, public-sharing refusal; `--selftest` | LOCKED |  | §7, PD-14 | pure |
| I2 | I1 | S | `share-pattern.js`: mode 1 files (`pattern.json`, `evidence.json`, README text with limitations); small-cell suppression test | LOCKED |  | §7, PD-10 |  |
| I3 | I2 | M | Zip writer without a new dependency (system `zip`, or a small stored-zip writer if absent), `pa_package` table; test | LOCKED |  | §6 | owner OK needed if a dependency is wanted |
| I4 | I3 | S | Route `POST /api/packages` (mode 1 only), permission `patterns:share`, audit; test | LOCKED |  | §10 |  |
| I5 | I4 | S | Share tab part 1: pick pattern version, mode 1, what is inside, build and download | LOCKED |  | §8 |  |
| I6 | I2 | M | `share-aggregate.js`: mode 2 tables (distributions, age band and sex strata) with suppression; `SHARE_AGGREGATE_ENABLED` gate; test | LOCKED |  | §7 |  |
| I7 | I6, I5 | S | Share tab part 2: mode 2, switch state shown, warnings | LOCKED |  | §8 |  |
