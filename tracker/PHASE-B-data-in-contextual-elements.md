# Phase B: Data in, contextual elements

Status: **OPEN** (started 2026-12-17). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| B2a | B1 | S | Import tab shell in `index.html`: tab button, batch name field, attestation checkbox (PD-17, blocks send), file and folder pickers, file list | TODO |  | §8 | UI only, textContent only, no network |
| B2b | B2a | S | `import-client.js` (browser module, pure functions): read files, parse JSON/NDJSON, split bundles into chunks under the size limit, local check; `--selftest` | TODO |  | §8 | no DOM; limit from `IMPORT_MAX_BYTES` (16 MB default) |
| B2c | B2a, B2b | S | Wire chunked send to the import route with progress and per-chunk result report | TODO |  | §8 | password lock, attestation sent as `attested:true` |
| B2d | B2c | S | Retry of failed chunks, summary counts, 390 px and 1280 px, keyboard line per result; route-level test of chunk retry | TODO |  | §8 | counts must not change on re-send (B1d) |
| B3 | B1 | S | Copy `terminology.js`, `knowledge.js`; terminology status strip | TODO |  | §4.2 |  |
| B4 | B1 | S | `cce-time.js`: primary-time table per resource type, kinds, precision parser, comparison rule (same-day = simultaneous); `--selftest` | TODO |  | §5.1, PD-12 | pure functions, no DB |
| B5 | B4 | L | `cce.js` part 1: SQL builder for `cce_<batch>` from Condition, Encounter, Observation | TODO |  | §5.1 | parameterised, scoped views |
| B6 | B5 | S | `cce.js` part 2: MedicationRequest, Procedure, Immunization, Allergy; `--selftest` | TODO |  | §5.1 |  |
| B7 | B6 | S | `cce-quality.js`: missingness report (time, code, unit per element), dataset version hash; test | TODO |  | §5.1, §5.2 |  |
| B8 | B7, B2 | S | Elements tab: dictionary table, time kinds present, missingness | TODO |  | §8 |  |
| B9 | B3, B6 | S | Lab flags from copied `lab-ranges.js` on lab elements (demo ranges labelled) | TODO |  | §5.1 |  |
