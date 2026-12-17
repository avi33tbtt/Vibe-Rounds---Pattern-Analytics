# Phase B: Data in, contextual elements

Status: **OPEN** (started 2026-12-17). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| B3a | B1 | S | Copy `terminology.js`, `terminology-files.js` byte for byte from the cohort app `5536c27`; rows in `docs/COPIED.md`; both `--selftest` pass | TODO |  | §4.2 | copy only, no edits; no wiring |
| B3b | B3a | S | Copy `population.js`, `knowledge.js` byte for byte (cohort `5536c27`); rows and a note in `docs/COPIED.md`; `node knowledge.js --selftest` passes | TODO |  | §4.2 | needs `population.js`, not in the plan list; `./analytics` is lazy and not copied; do not wire its routes (FHIR connector uses the network) |
| B3c | B3a | S | Terminology status strip on the Data tab: demo dictionary label, systems and code counts from `terminology.js`; test | TODO |  | §8 | read-only, textContent only |
| B4 | B1 | S | `cce-time.js`: primary-time table per resource type, kinds, precision parser, comparison rule (same-day = simultaneous); `--selftest` | TODO |  | §5.1, PD-12 | pure functions, no DB |
| B5 | B4 | L | `cce.js` part 1: SQL builder for `cce_<batch>` from Condition, Encounter, Observation | TODO |  | §5.1 | parameterised, scoped views |
| B6 | B5 | S | `cce.js` part 2: MedicationRequest, Procedure, Immunization, Allergy; `--selftest` | TODO |  | §5.1 |  |
| B7 | B6 | S | `cce-quality.js`: missingness report (time, code, unit per element), dataset version hash; test | TODO |  | §5.1, §5.2 |  |
| B8 | B7, B2 | S | Elements tab: dictionary table, time kinds present, missingness | TODO |  | §8 |  |
| B9 | B3, B6 | S | Lab flags from copied `lab-ranges.js` on lab elements (demo ranges labelled) | TODO |  | §5.1 |  |
