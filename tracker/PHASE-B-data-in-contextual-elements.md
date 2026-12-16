# Phase B: Data in, contextual elements

Status: **LOCKED** (waits for "start phase B"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| B1 | A5 | M | Copy import core (`import-core.js`, `case-file-routes.js`) and `interop/`; import route with attestation (PD-17); test with fixture | LOCKED |  | §4.2 | from Case app `52a724f` |
| B2 | B1 | M | Import tab UI: files or folder, check, chunked send, report, retry | LOCKED |  | §8 | one UI section |
| B3 | B1 | S | Copy `terminology.js`, `knowledge.js`; terminology status strip | LOCKED |  | §4.2 |  |
| B4 | B1 | S | `cce-time.js`: primary-time table per resource type, kinds, precision parser, comparison rule (same-day = simultaneous); `--selftest` | LOCKED |  | §5.1, PD-12 | pure functions, no DB |
| B5 | B4 | L | `cce.js` part 1: SQL builder for `cce_<batch>` from Condition, Encounter, Observation | LOCKED |  | §5.1 | parameterised, scoped views |
| B6 | B5 | S | `cce.js` part 2: MedicationRequest, Procedure, Immunization, Allergy; `--selftest` | LOCKED |  | §5.1 |  |
| B7 | B6 | S | `cce-quality.js`: missingness report (time, code, unit per element), dataset version hash; test | LOCKED |  | §5.1, §5.2 |  |
| B8 | B7, B2 | S | Elements tab: dictionary table, time kinds present, missingness | LOCKED |  | §8 |  |
| B9 | B3, B6 | S | Lab flags from copied `lab-ranges.js` on lab elements (demo ranges labelled) | LOCKED |  | §5.1 |  |
