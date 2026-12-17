# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | B3 | pushed direct | Split B3 (M) into B3a to B3c (all S); knowledge.js needs population.js and terminology-files.js. Tracker only. Next: B3a. |
| 2026-12-18 | B2d | pushed direct | Retry of failed parts, totals, focusable lines, narrow-screen CSS; 3 route retry tests. 26 related tests pass. B2 done. |
| 2026-12-18 | B2c | pushed direct | Data tab sends chunks with progress and per-part report; /import-client.js served. 21 tests pass; stubbed run ok. |
| 2026-12-18 | B2b | pushed direct | import-client.js: parse JSON/NDJSON, local check, size-limited chunks; selftest and 4 tests pass. |
| 2026-12-18 | B2a | pushed direct | Data tab shell in index.html: batch name, attestation gate, pickers, file list; send stays off. 4 tests pass. |
| 2026-12-18 | B2 | pushed direct | Split B2 (M) into B2a to B2d (all S); tracker only, no code. Next: B2a. |
| 2026-12-17 | B1d | zip pa-B1d-2026-12-17 | Import route with password lock and attestation; 4 tests; fixtures imported twice on PostgreSQL 16, counts unchanged. |
| 2026-12-17 | B1c | zip pa-B1d-2026-12-17 | fhir-map.js and synthetic bundle fixtures; 2 tests pass. |
| 2026-12-17 | B1b | zip pa-B1d-2026-12-17 | fhir-tables.js table shape for fhir_*_<batch>; 2 tests pass. |
| 2026-12-17 | B1a | zip pa-B1d-2026-12-17 | import-core.js and interop/ copied unchanged; 2 tests pass. |
| 2026-12-17 | B1 | zip pa-B1d-2026-12-17 | B1 was size M: split into B1a to B1d; phase B opened. |
| 2026-12-17 | A5d | zip pa-A5d-2026-12-17 | Server start wires database, first admin and read-only check; phase A done. 2 tests; login checked on PostgreSQL 16. |
