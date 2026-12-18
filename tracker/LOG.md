# Log (newest first, one line each, 200 characters max; keep the last 10, older lines go to `docs/archive/LOG.md`)

| Date | Row | Delivery | Result |
|------|-----|----------|--------|
| 2026-12-18 | D2 | pushed direct | Split D2 (M) into D2a to D2c, each S (tracker only). Next: D2a. |
| 2026-12-18 | D1 | pushed direct | registry-schema.js: pa_pattern, pa_pattern_version, pa_evidence, PAT- ids, append-only triggers; real PostgreSQL test passes. Next: D2 (size M, split first). |
| 2026-12-18 | N12 | pushed direct | cascade-strata.js: crude beside age, sex, encounter and follow-up strata; disagreement flag; reverse order; in /api/cascade/test. Next: D1 (N7 needs D2). |
| 2026-12-18 | N8 | pushed direct | cascade-state.js: six answer states with a reason, returned by /api/cascade/test; not on the tab yet. Next: N12. |
| 2026-12-18 | N6b | pushed direct | Example patients on the tab: three groups, cleared on change, plain 403 message. Next: N8. |
| 2026-12-18 | N6a | pushed direct | POST /api/cascade/examples: admin only, 5 per group, step dates, no patient ids; audit counts only. Next: N6b. |
| 2026-12-18 | N6 | pushed direct | Split N6 into N6a (examples endpoint, admin only) and N6b (tab section); tracker only, no code. Next: N6a. |
| 2026-12-18 | N5d | pushed direct | Time between steps, strength, other orders, data quality on the tab. Age filter still excludes all. Next: N6. |
| 2026-12-18 | N5c | pushed direct | Run button, eligible, reasons and class counts with denominators. Age filter excludes all: no index date. Next: N5d. |
| 2026-12-18 | N5b | pushed direct | Window, gap, age and sex inputs; client check as cascade-def.js; plain wording. Next: N5c. |
| 2026-12-18 | N5a | pushed direct | Test Your Cascade tab: batch, cohort and 2 to 4 step builder; no run yet. Next: N5b. |
| 2026-12-18 | N5 | pushed direct | Split N5 into N5a to N5d (tab shell and step builder, window and wording, run and counts, intervals and strength and quality); tracker only, no code. Next: N5a. |
