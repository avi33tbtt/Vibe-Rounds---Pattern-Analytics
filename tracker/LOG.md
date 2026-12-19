# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | EL-T-rm | pushed direct | Owner ask: Elements timeline removed (tick boxes, timeline panel, drawing code, GET /api/elements/timeline, its SQL and test); case id list, CSV and Copy kept. OA4 note updated. Next: OA3. |
| 2026-12-19 | OA2 | pushed direct | OA2: GET /api/explorer/patient?id=: one case grouped (7 groups, labs with flag and range), per-group total and truncated (cap 200), duplicates once; 4 tests. Next: OA3. |
| 2026-12-19 | OA1 | pushed direct | OA1: explorer-routes.js GET /api/explorer/patients (case id search, element filter, 4 sorts, 25 to 100 a page, total, rows per resource), audit explorer.view; 6 tests. Next: OA2. |
| 2026-12-19 | OA1-OA7 | pushed direct | Tracker only: owner asks split into new phase OA (before R): patient data explorer OA1 to OA4, any-order cascade test OA5 to OA7. Next: OA1. |
| 2026-12-19 | EL-X | pushed direct | Owner ask: Elements case ids: Download case ids (CSV) and Copy list (all pages, cut at 50,000 and said; formula-safe CSV); 11 tests. Next: OA1. |
| 2026-12-19 | EL-T | pushed direct | Owner ask: Elements tab timeline. Tick 1 to 20 case ids, then all data points or only the ticked elements, for one case or all together; SVG plus text list, no time listed; 18 tests. |
| 2026-12-19 | R3a | pushed direct | R3a: cascade-timeline.js (pure, selftest): per step reached, first occurrence, transition share; per transition gap n, median, quartiles; masked (PD-10); 6 tests. Next: R3b. |
| 2026-12-19 | R3 | pushed direct | Tracker only: R3 (timeline view) split into R3a (pure model), R3b (repeats), R3c (job and route), R3d (UI timeline), R3e (UI occurrences and repeats). Next: R3a. |
| 2026-12-19 | R2d | pushed direct | R2d: cascade graph part 4: filters (smallest patients, most steps), run window shown (not a filter), Expand or Collapse, first layer open; list and label follow; 7 UI tests. Next: R3. |
| 2026-12-19 | AI-SET | pushed direct | Owner ask: AI settings get Save (browser storage, key as plain text, said on page), Test connection (one tiny request, plain errors) and Clear saved; storage confined to one block; 9 tests. Next: R2d. |
