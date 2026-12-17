# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | B5 | pushed direct | Split B5 (L) into B5a to B5e (all S); tracker only, no code. Next: B5a. |
| 2026-12-18 | B4 | pushed direct | cce-time.js: primary-time table, precision parser, compare (same day = simultaneous); selftest and 5 tests pass. |
| 2026-12-18 | B3c | pushed direct | Terminology status strip and GET /api/terminology/status (demo label, counts). 44 related tests pass. B3 done. |
| 2026-12-18 | B3b | pushed direct | Copied population.js, knowledge.js unedited (cohort 5536c27); selftests and 8 tests pass; not wired; analytics.js not copied. |
| 2026-12-18 | B3a | pushed direct | Copied terminology.js, terminology-files.js unedited (cohort 5536c27); COPIED.md rows; selftests and 3 tests pass. |
| 2026-12-18 | B3 | pushed direct | Split B3 (M) into B3a to B3c (all S); knowledge.js needs population.js and terminology-files.js. Tracker only. Next: B3a. |
| 2026-12-18 | B2d | pushed direct | Retry of failed parts, totals, focusable lines, narrow-screen CSS; 3 route retry tests. 26 related tests pass. B2 done. |
| 2026-12-18 | B2c | pushed direct | Data tab sends chunks with progress and per-part report; /import-client.js served. 21 tests pass; stubbed run ok. |
| 2026-12-18 | B2b | pushed direct | import-client.js: parse JSON/NDJSON, local check, size-limited chunks; selftest and 4 tests pass. |
| 2026-12-18 | B2a | pushed direct | Data tab shell in index.html: batch name, attestation gate, pickers, file list; send stays off. 4 tests pass. |
| 2026-12-18 | B2 | pushed direct | Split B2 (M) into B2a to B2d (all S); tracker only, no code. Next: B2a. |
| 2026-12-17 | B1d | zip pa-B1d-2026-12-17 | Import route with password lock and attestation; 4 tests; fixtures imported twice on PostgreSQL 16, counts unchanged. |
