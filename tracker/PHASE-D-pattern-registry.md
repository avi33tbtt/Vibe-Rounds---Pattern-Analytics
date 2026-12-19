# Phase D: Pattern Registry

Status: **OPEN** (flagship, §17, 2026-12-18). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| D5a | D4 | S | `registry.js` `checkCandidate`: a candidate whose definition has a `kind` of association, sequence, temporal or anomaly is checked by `pattern-def.js` `validate` (a definition with no kind stays a cascade hypothesis, `validateHypothesis`); hash from `definitionHash`; no change for cascade saves; tests incl. the old D4 and cascade-save tests | TODO |  | PD-4, §6 | found at D5: today only sequence hypotheses can be saved, so a pair candidate cannot be a Draft |
| D5b | D5a, C14b | S | Discover, pure builder `draftOf(kind, candidate, run)`: association, sequence, unexpected and rare candidates become `{ kind, title, definition, evidence: { stats, stat_status, run_id } }` (masked numbers only, a hidden number stays hidden, no sample_refs); title from element names; UI test of the built body | TODO |  | §8, PD-10 | temporal, rate and outlier have no matching definition kind (temporal needs measure, pre and post days; rate and outlier none): owner to decide before they get a Save button |
| D5c | D5b | S | Discover evidence card: "Save as Draft" calls `POST /api/patterns` with that body; shows the new id and version or the plain error; button off while saving; a saved candidate says so; UI test | TODO |  | §8 | text only |
| D5d | D5c | S | Discover: "Save all that pass" saves every candidate with statistical status `supported`, one after another, with a count of saved, failed and skipped; stops on a sign-in or database error; UI test | TODO |  | §8 | owner to confirm that "pass" means `supported` (weak is not saved) |
| D7a | D6b | S | Registry tab part 2a, pattern page shell: a click on a row loads `GET /api/patterns/:id`; header with id, title, kind, current version, label and the three status chips (separate); Back to the list; loading, not-found and error states; UI test | TODO |  | §8 |  |
| D7b | D7a | S | Registry tab part 2b, definition and versions: the definition of the shown version in words (steps, window, order rule, as the definition gives them, element names as coded), version list (number, title, who, when, short hash) where a click shows that version's definition; UI test | TODO |  | §8, PD-4 |  |
| D7c | D7a | S | Registry tab part 2c, evidence runs: one entry per run (run id, version, statistical status, when) with the masked counts, missingness and time summary as saved (no patient ids; hidden stays hidden); newest first; UI test | TODO |  | §8, PD-10 |  |
| D8 | D7 | S | Provenance block on the pattern page: dataset and version, algorithm and parameters, first and last discovery, supporting statistics | TODO |  | PD-7 |  |
| D9 | D7 | S | Registry export to JSON and CSV (patterns, statuses, no patient data) | TODO |  | §6 |  |
