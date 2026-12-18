# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C3 split | pushed direct | Tracker only: C3 (M) split into C3a candidates, C3b 2x2 count SQL, C3c small-cell rule (all S). Next: C3a. Also removed the stale live F5 row (already archived DONE). |
| 2026-12-19 | E4 | pushed direct | Stale rule: loader marks AI reviews stale in SQL (version or latest run changed, not stored); lifecycle ignores stale and error rows. 5 tests. Phase E done. |
| 2026-12-19 | E3f | pushed direct | Result card after send: ok or error row, plausibility, flags, errors, advisory; refreshes AI panel and timeline (this review only: no read route yet). 4 tests. Next: E4. |
| 2026-12-19 | E3e | pushed direct | Review tab: Send calls the model from the browser with the previewed request, posts hash, model and reply to ai-result; cancel, failure states. 9 tests. Next: E3f. |
| 2026-12-19 | E3d | pushed direct | AiWire in page: build model request from previewed instructions and input only (key in header), extract reply text with plain failures. Pure. 6 tests, 52 UI pass. Next: E3e. |
| 2026-12-19 | E3c | pushed direct | Review tab: Preview button posts to ai-preview, shows exact request, hash and run read-only; AiPreview.last(). 5 tests, 46 UI tests pass. Next: E3d. |
| 2026-12-19 | E3b | pushed direct | Review tab: PDISC-1 disclaimer and acceptance tick; AiConsent.value; page text tested equal to server text; no storage. 4 tests, 40 UI tests pass. Next: E3c. |
| 2026-12-19 | E3a | pushed direct | Review tab: AI settings (endpoint, model, key) in page memory only; AiSettings.get; https or localhost; no storage. 4 tests, 36 UI tests pass. Next: E3b. |
| 2026-12-19 | E3 split | pushed direct | Tracker only: E3 (M) split into E3a settings, E3b disclaimer, E3c preview, E3d wire helper, E3e send, E3f result card (all S). Next: E3a. |
| 2026-12-19 | E2d | pushed direct | POST ai-result: needs this session's preview hash; checkOutput; ok or error row appended; flags returned; ids-only audit. 5 tests. Next: E3 (M, split first). |
| 2026-12-19 | E2c | pushed direct | ai-review-routes.js: POST ai-preview; switch and PDISC-1 checks, E1 request from latest run, hash stored per session, ids-only audit. 7 tests. Next: E2d. |
| 2026-12-19 | E2b | pushed direct | ai-review-gate.js: switch (default off), PDISC-1 acceptance per session, single-use preview hash bound to session, pattern, version, run. 7 tests. Next: E2c. |
