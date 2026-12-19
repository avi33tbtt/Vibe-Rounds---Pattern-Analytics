# Phase R: Cascade views and evidence

Status: **OPEN** (waits for "start phase R"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| R2a | R1 | S | Discover tab, graph part 1: pure `graphOf(tree)` in a marked block of the page script (layers by step count, nodes with patients, edges parent to child with strength = child patients over parent patients, null when a number is hidden), tested by `vm` like the demo block; no drawing yet | TODO |  | CS5 | PD-10 |
| R2b | R2a | S | Same tab, graph part 2: SVG drawing from `graphOf` (node size = patients, edge width = strength, arrowhead = order, labels and titles by textContent, `role="img"` and label) and a text alternative list with one line per edge; hidden numbers drawn at the smallest size and said so; UI tests | TODO |  | CS5 | PD-10 |
| R2c | R2b | S | Same tab, graph part 3: a click or Enter on a node or edge shows its figures (patients, share of the parent, the tested table, status and q when it is a tested cascade) beside the graph; keyboard reachable; hidden stays hidden; UI tests | TODO |  | CS5 |  |
| R2d | R2c | S | Same tab, graph part 4: filters (minimum patients, number of steps; the window is fixed by the run and shown, not a filter) and expand or collapse of a node (first level shown by default); the text alternative follows the filters; UI tests | TODO |  | CS5 | window per run |
| R3 | R1 | M | Timeline view: repeats, gaps, share at each transition | TODO |  | CS5 |  |
| R4 | R1 | S | Matching, not matching, incomplete-follow-up examples side by side | TODO |  | CS5 |  |
