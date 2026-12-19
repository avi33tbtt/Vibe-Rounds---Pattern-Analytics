# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-19 | AI-SET | pushed direct | Owner ask: AI settings get Save (browser storage, key as plain text, said on page), Test connection (one tiny request, plain errors) and Clear saved; storage confined to one block; 9 tests. Next: R2d. |
| 2026-12-19 | R2c | pushed direct | R2c: cascade graph part 3: click, Enter or Space on a node or edge shows patients, share of the parent, status, q and table beside the graph (hidden stays hidden), 5 UI tests. Next: R2d. |
| 2026-12-19 | EL-AI | pushed direct | Owner ask: browser-side AI provider presets (OpenRouter, Gemini, ChatGPT, Claude) and an Elements assistant suggesting 2 to 4 element combinations, case ids, send to cascade; 11 tests. Next: R2c. |
| 2026-12-19 | DC-ID | pushed direct | Owner ask: Discover evidence card Show all case ids (patients with all of the lead's elements, via /api/elements/cases, 500 a page, Load more), says order and window are not applied; 3 tests. |
| 2026-12-19 | EX-R | pushed direct | Owner ask: Show all patients (examples job all: true, up to 500 per group, totals); Try other examples on Test Your Cascade (random pair, skip last) and Discover (random anchor, lab, event); 9 tests. |
| 2026-12-19 | EL-C | pushed direct | Owner ask, outside the rows: Elements tab Send to Test Your Cascade (2 to 4 ticked codes become the ordered steps, batch passed on, nothing runs by itself), 4 tests. Next: R2c. |
| 2026-12-19 | R2b | pushed direct | R2b: cascade graph SVG (size = patients, width = strength, arrowhead = order, role img) plus one-line-per-edge text list, hidden drawn smallest and said so, 5 tests. Next: R2c. |
| 2026-12-19 | R2a | pushed direct | R2a: pure graphOf in a marked block of the page script (layers by steps, stable order, edge strength child over parent, hidden stays null), vm-tested, 5 tests. Next: R2b. |
| 2026-12-19 | R2 | pushed direct | Tracker only: R2 split into R2a (graph model), R2b (SVG and text alternative), R2c (click figures), R2d (filters and expand). Next: R2a. |
| 2026-12-19 | R1 | pushed direct | R1: Discover tab Cascades group and evidence card: denominators by outcome, left-out reasons, total only when nothing hidden, batch quality report; 3 UI tests. Next: R2 (M, split first). |
| 2026-12-19 | Q3c | pushed direct | Q3c: miner-patient.js patientTrajectory (comparable group plus trajectory difference, patient scope, masked counts only, owner detail), 5 tests; phase Q done. Next: R1. |
| 2026-12-19 | Q3b | pushed direct | Q3b: miner-patient.js trajectoryDifference (change from first reading at offsets vs reference median and MAD, no_spread, min_points never under 5), 6 tests. Next: Q3c. |
