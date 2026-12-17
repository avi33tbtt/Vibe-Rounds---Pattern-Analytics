| B1 | A5 | M | Copy import core and `interop/`; import route with attestation (PD-17) | SPLIT | 2026-12-17 | §4.2 | split into B1a to B1d |
| B1a | A5 | S | Copy `import-core.js` and `interop/` unchanged; rows in `COPIED.md`; test | DONE | 2026-12-17 | §4.2 | import-core.js and interop/ copied unchanged; COPIED.md rows; import-core.test.js 2 pass. |
| B1b | B1a | S | `fhir-tables.js`: batch names and `fhir_*_<batch>` table DDL taken from Case app `server.js`; test | DONE | 2026-12-17 | PD-3 | fhir-tables.js: batch names and table DDL from Case app; fhir-tables.test.js 2 pass. |
| B1c | B1b | S | `fhir-map.js`: resource to column values, from the same file; synthetic fixtures; test | DONE | 2026-12-17 | §4.2 | fhir-map.js from Case app; synthetic bundle fixtures; fhir-map.test.js 2 pass. |
| B1d | B1c | S | `POST /api/import/fhir`: attestation (PD-17), import password, batch transaction; test | DONE | 2026-12-17 | §10 | POST /api/import/fhir: password lock, attestation, one transaction; 4 tests pass; checked on PostgreSQL 16. |
| B2 | B1 | M | Import tab UI: files or folder, check, chunked send, report, retry | SPLIT |  | §8 | one UI section |
