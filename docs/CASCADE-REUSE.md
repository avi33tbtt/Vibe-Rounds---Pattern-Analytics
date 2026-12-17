# Cascade: what is reused (row M1)

Read on 2026-12-18: cohort app `5536c27` `pathways.js`, Case app `52a724f` `case-patterns.js`, this repo's import code.
"Copy" = same file, logged in `COPIED.md`. "Adapt" = take named functions or the method into new code. "New" = write it here.

## Verdict

| Source | Verdict | Take | Leave |
|--------|---------|------|-------|
| `pathways.js` sequence counting | Adapt | `median`, `pct`, `assign`, `buildFlow`, `buildVariants` (pure; small cells pooled) | SQL (needs the cohort app's scope engine and `dx/ob/rx/en` CTEs), routes, care stages, expected-versus-observed (demo links) |
| `case-patterns.js` recurrence | Adapt | gap method of `repeats`; windowed pairs of `order` | `analyze`, routes, `case-scope`, `case-expected`, lab trends, wording about one case |
| Events and time | New | read `cce_<batch>` | both apps' own date handling |
| Test Your Cascade | New | nothing found (CS1) | |

Neither file is copied whole.

## What must change when adapting

- **Same day is not an order.** `pathways.js` orders same-day events by kind (diagnosis, encounter, lab, procedure, drug). A cascade must treat them as unordered, as `order` already does.
- **Precision.** Both work in whole days and ignore precision. A year or month value must not be ordered against a day inside it (`t_precision`, CS2).
- **First occurrence only.** `pathways.js` keeps the first time of each code after the diagnosis. Recurrence needs every occurrence.
- **Small cells.** `buildFlow` and `buildVariants` take `minCell` (default 5, PD-10). Keep it. The pooled "other" count can itself be under 5, so check it before showing.

## What imports

| Resource | Imported | Notes |
|----------|----------|-------|
| `MedicationRequest` | yes, `fhir_medication` | |
| `MedicationStatement` | yes, `fhir_medication` | |
| `MedicationAdministration` | **no** | |
| `MedicationDispense` | **no** | |
| `Medication` | **no** | A request that only has `medicationReference` imports with no code |
| `DiagnosticReport` | **no** | Its results count only if sent as `Observation` resources |

Resource types that are not stored are ignored without being counted as skipped, so the import summary does not show them.

## For later rows

- Cascade medication events mean "requested" or "stated", not "given" or "dispensed". Say so on screen.
- Data that codes drugs through `medicationReference` needs that reference resolved at import. `knowledge.js` has code for this in its connector path, which is not wired here.
