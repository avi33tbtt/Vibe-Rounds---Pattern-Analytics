# Phase B: Data in, contextual elements

Status: **OPEN** (started 2026-12-17). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| B5a | B4 | S | `cce-sql.js`: SQL text for the time columns (`t`, `t_kind`, `t_precision`, `t_end`) from the `cce-time.js` table; regex-guarded casts so bad text gives null, never an error; `--selftest` on the generated text | TODO |  | §5.1 | no DB; precision from text length (4, 7, 10, else instant) |
| B5b | B5a | S | `cce.js`: Condition part of `cce_<batch>` (from `fhir_diagnosis_<batch>` and `json_content`: system, code, display, encounter ref) | TODO |  | §5.1 | batch suffix checked with `validSuffix`; no values in SQL text |
| B5c | B5a | S | `cce.js`: Observation part (value_num, unit, value_code from `json_content`; `flag` null until B9) | TODO |  | §5.1 | same column list as B5b |
| B5d | B5b, B5c | S | `cce.js`: Encounter part, `viewSql(batch)` joining the parts with UNION ALL, `--selftest` | TODO |  | §5.1 | one fixed column list; `CREATE OR REPLACE VIEW` |
| B5e | B5d | S | Test on PostgreSQL: create `cce_<batch>` from the fixtures, check rows and times against `timeOf`; skipped without `SMOKE_DATABASE_URL` | TODO |  | §5.1 | prints a skip line, never a pass, when there is no database |
| B6 | B5 | S | `cce.js` part 2: MedicationRequest, Procedure, Immunization, Allergy; `--selftest` | TODO |  | §5.1 |  |
| B7 | B6 | S | `cce-quality.js`: missingness report (time, code, unit per element), dataset version hash; test | TODO |  | §5.1, §5.2 |  |
| B8 | B7, B2 | S | Elements tab: dictionary table, time kinds present, missingness | TODO |  | §8 |  |
| B9 | B3, B6 | S | Lab flags from copied `lab-ranges.js` on lab elements (demo ranges labelled) | TODO |  | §5.1 |  |
