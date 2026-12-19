# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | D5 split | pushed direct | Tracker only: D5 (M) split into D5a registry accepts pair kinds, b draftOf builder, c Save as Draft, d save all that pass (all S). Next: D5a. |
| 2026-12-19 | G1 split | tracker only | G1 (M) split into G1a classify, G1b recompute association and sequence, G1c recompute anomaly and temporal, G1d revalidateVersion (all S). Next: G1a. |
| 2026-12-19 | D9 | pushed direct | Registry export: GET /api/patterns/export.json and .csv, same filters, all rows, list fields only, formula-safe CSV, audit pattern.export. 4 tests. Phase D done. Next: G1 (M, split first). |
| 2026-12-19 | D8 | pushed direct | Provenance block: dataset and version, algorithm and parameters, first and last discovery, supporting stats; run record joined into GET pattern. 2 UI tests. Next: D9. |
| 2026-12-19 | D7c | pushed direct | Pattern page evidence runs: one entry per run, newest first, numbers as saved (hidden stays hidden, "<5" kept), no record ids. 3 UI tests. D7 done. Next: D8. |
| 2026-12-19 | D7 split | pushed direct | Tracker only: D7 (M) split into D7a pattern page shell, b definition and versions, c evidence runs (all S). Next: D7a. |
| 2026-12-19 | C14b | pushed direct | Discover evidence card: counts (2x2 or per kind), effect numbers, status, reasons, run id, demo flag; masked stays masked, no cause wording. 3 UI tests. Next: D7 (M, split first). |
| 2026-12-19 | D6d | pushed direct | Registry filters (title, kind, label), paging; labels sent by GET /api/patterns so the page writes no status word. 2 UI tests. D6 done. Next: D7 (M, split first). |
| 2026-12-19 | D6c | pushed direct | Registry table: three separate chips per row (statistical, AI, human), older-run note, unknown never shown as a pass. 2 UI tests. Next: D6d. |
| 2026-12-19 | D6b | pushed direct | Registry tab table: GET /api/patterns, id, title, kind, version, label; loading, empty, error states; newest answer wins. 4 UI tests. Next: D6c. |
| 2026-12-19 | C14a | pushed direct | Discover tab: candidates per kind group, best q first, top 50 + show all, masked counts never 0. 2 UI tests. PD-23, 25, 31-34 accepted. Next: D6b (then C14b). |
| 2026-12-19 | D6a | pushed direct | registry.js statuses(): ai_status (none, reviewed, stale, error) and human_status (none or the decision, current flag) in list and get, apart from the label. 4 tests. Next: D6b. |
