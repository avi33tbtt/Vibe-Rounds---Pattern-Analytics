# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | D7 split | pushed direct | Tracker only: D7 (M) split into D7a pattern page shell, b definition and versions, c evidence runs (all S). Next: D7a. |
| 2026-12-19 | C14b | pushed direct | Discover evidence card: counts (2x2 or per kind), effect numbers, status, reasons, run id, demo flag; masked stays masked, no cause wording. 3 UI tests. Next: D7 (M, split first). |
| 2026-12-19 | D6d | pushed direct | Registry filters (title, kind, label), paging; labels sent by GET /api/patterns so the page writes no status word. 2 UI tests. D6 done. Next: D7 (M, split first). |
| 2026-12-19 | D6c | pushed direct | Registry table: three separate chips per row (statistical, AI, human), older-run note, unknown never shown as a pass. 2 UI tests. Next: D6d. |
| 2026-12-19 | D6b | pushed direct | Registry tab table: GET /api/patterns, id, title, kind, version, label; loading, empty, error states; newest answer wins. 4 UI tests. Next: D6c. |
| 2026-12-19 | C14a | pushed direct | Discover tab: candidates per kind group, best q first, top 50 + show all, masked counts never 0. 2 UI tests. PD-23, 25, 31-34 accepted. Next: D6b (then C14b). |
| 2026-12-19 | D6a | pushed direct | registry.js statuses(): ai_status (none, reviewed, stale, error) and human_status (none or the decision, current flag) in list and get, apart from the label. 4 tests. Next: D6b. |
| 2026-12-19 | D6 split | pushed direct | Tracker only: D6 (M) split into D6a ai and human status in list, b table, c status chips, d filters (all S). Next: D6a. |
| 2026-12-19 | D4 | pushed direct | patterns-routes.js: POST/GET /api/patterns, GET /api/patterns/:id; audit pattern.list, pattern.view; no client sample_refs. Selftest, 8 fake-pool tests. Next: D6 (M, split first). |
| 2026-12-19 | C14 split | pushed direct | Tracker only: C14 (M) split into C14a list, b evidence card, c drill.js sampleRefs, d POST /api/discover/records, e drill-down UI (all S). Next: D4. |
| 2026-12-19 | C13 | pushed direct | Discover tab part 1: batch, kinds, scope, parameters, demo-value banner, targets, run, progress; result kept for C14. 8 UI tests. Next: C14 (M, split first). |
| 2026-12-19 | C12d | pushed direct | GET /api/runs, /api/runs/:id (stored record, no results); run.js listRuns; audit run.list, run.view. 4 tests, 2 old tests updated. C12 done. Next: C13. |
