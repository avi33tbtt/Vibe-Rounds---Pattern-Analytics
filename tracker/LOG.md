# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | C4 split | pushed direct | Tracker only: C4 (L) split into C4a per-pair stats, C4b FDR over the run, C4c status, C4d planted test (all S). Next: C4a. |
| 2026-12-19 | C3c | pushed direct | applyCellRule: small-cell rule (PD-10) on pair counts; insufficient_data, masked table, no total when a cell is hidden, min cell never under 5. 6 tests. Next: C4 (L, split). |
| 2026-12-19 | C3b | pushed direct | Pair count SQL: parameterised SELECT, patients not events, five counts only. Fake-pool tests pass; PG test written but skipped (no SMOKE_DATABASE_URL). Next: C3c. |
| 2026-12-19 | C3a | pushed direct | miner-assoc.js candidates(): pairs by scope, min_exposed pre-filter, ordered and capped, pure. Selftest, 8 tests. Next: C3b. |
| 2026-12-19 | C3 split | pushed direct | Tracker only: C3 (M) split into C3a candidates, C3b 2x2 count SQL, C3c small-cell rule (all S). Next: C3a. Also removed the stale live F5 row (already archived DONE). |
| 2026-12-19 | E4 | pushed direct | Stale rule: loader marks AI reviews stale in SQL (version or latest run changed, not stored); lifecycle ignores stale and error rows. 5 tests. Phase E done. |
| 2026-12-19 | E3f | pushed direct | Result card after send: ok or error row, plausibility, flags, errors, advisory; refreshes AI panel and timeline (this review only: no read route yet). 4 tests. Next: E4. |
| 2026-12-19 | E3e | pushed direct | Review tab: Send calls the model from the browser with the previewed request, posts hash, model and reply to ai-result; cancel, failure states. 9 tests. Next: E3f. |
| 2026-12-19 | E3d | pushed direct | AiWire in page: build model request from previewed instructions and input only (key in header), extract reply text with plain failures. Pure. 6 tests, 52 UI pass. Next: E3e. |
| 2026-12-19 | E3c | pushed direct | Review tab: Preview button posts to ai-preview, shows exact request, hash and run read-only; AiPreview.last(). 5 tests, 46 UI tests pass. Next: E3d. |
| 2026-12-19 | E3b | pushed direct | Review tab: PDISC-1 disclaimer and acceptance tick; AiConsent.value; page text tested equal to server text; no storage. 4 tests, 40 UI tests pass. Next: E3c. |
| 2026-12-19 | E3a | pushed direct | Review tab: AI settings (endpoint, model, key) in page memory only; AiSettings.get; https or localhost; no storage. 4 tests, 36 UI tests pass. Next: E3b. |
