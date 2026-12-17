# Phase B: Data in, contextual elements

Status: **OPEN** (started 2026-12-17). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| B5 | B4 | L | `cce.js` part 1: SQL builder for `cce_<batch>` from Condition, Encounter, Observation | TODO |  | §5.1 | parameterised, scoped views; read times with `cce-time.js` (`fhir_diagnosis.onset_date` falls back to recordedDate, PD-12) |
| B6 | B5 | S | `cce.js` part 2: MedicationRequest, Procedure, Immunization, Allergy; `--selftest` | TODO |  | §5.1 |  |
| B7 | B6 | S | `cce-quality.js`: missingness report (time, code, unit per element), dataset version hash; test | TODO |  | §5.1, §5.2 |  |
| B8 | B7, B2 | S | Elements tab: dictionary table, time kinds present, missingness | TODO |  | §8 |  |
| B9 | B3, B6 | S | Lab flags from copied `lab-ranges.js` on lab elements (demo ranges labelled) | TODO |  | §5.1 |  |
