# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | N6a | pushed direct | POST /api/cascade/examples: admin only, 5 per group, step dates, no patient ids; audit counts only. Next: N6b. |
| 2026-12-18 | N6 | pushed direct | Split N6 into N6a (examples endpoint, admin only) and N6b (tab section); tracker only, no code. Next: N6a. |
| 2026-12-18 | N5d | pushed direct | Time between steps, strength, other orders, data quality on the tab. Age filter still excludes all. Next: N6. |
| 2026-12-18 | N5c | pushed direct | Run button, eligible, reasons and class counts with denominators. Age filter excludes all: no index date. Next: N5d. |
| 2026-12-18 | N5b | pushed direct | Window, gap, age and sex inputs; client check as cascade-def.js; plain wording. Next: N5c. |
| 2026-12-18 | N5a | pushed direct | Test Your Cascade tab: batch, cohort and 2 to 4 step builder; no run yet. Next: N5b. |
| 2026-12-18 | N5 | pushed direct | Split N5 into N5a to N5d (tab shell and step builder, window and wording, run and counts, intervals and strength and quality); tracker only, no code. Next: N5a. |
| 2026-12-18 | N4 | pushed direct | POST /api/cascade/test: patterns:run, audit cascade.test (hash and counts), read-only, counts under 5 masked, no patient ids. Next: N5 (M, split first). |
| 2026-12-18 | N3 | pushed direct | cascade-strength.js: exposed vs unexposed 2x2 (OR, CI, Fisher), left-out counts, counts under 5 masked, alternative orders; equals planted A and B. Next: N4. |
| 2026-12-18 | N2d | pushed direct | cascade-test.js: batch run over eventsSql; counts, reasons and lag (315 and 235 days) equal planted A and B, also on PostgreSQL 16. Next: N3. |
