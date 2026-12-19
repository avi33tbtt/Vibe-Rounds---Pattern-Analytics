# Phase R: Cascade views and evidence

Status: **OPEN** (waits for "start phase R"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| R3a | R1 | S | New `cascade-timeline.js` (pure, selftest): from per-patient step times (cascade-match.js) for one pattern, per step: patients reaching it, share of those who reached the step before (transition share), patients with a first occurrence; per transition: gap n, median, quartiles and not-measurable count via cascade-intervals.js; small cells masked (PD-10); tests | TODO |  | CS5 | pure only |
| R3b | R3a | S | Same module: repeats. Per pattern, patients with 2 or more separate occurrences (miner-recur.js patternRepeats), the spread of repeat counts, and the gap between occurrences (median, quartiles); masked; tests | TODO |  | CS5 | reuse P3 |
| R3c | R3b | S | Job and route `POST /api/cascade/timeline` for one pattern of a saved run (job per rule 10, progress, cancel, owner-only masked result, audited, permission-checked); 3 route tests, no database needed | TODO |  | CS5 | heavy: job |
| R3d | R3c | S | Discover tab: Show timeline button in the graph figures; draws the steps in order with patients, transition share and gap median per transition (SVG plus a text list, hidden stays hidden, never a cause); UI tests | TODO |  | CS5 | UI part 1 |
| R3e | R3d | S | Same section: first and later occurrences and repeats (patients with repeats, repeat count spread, gap between occurrences) with denominators; UI tests | TODO |  | CS5 | UI part 2 |
| R4 | R1 | S | Matching, not matching, incomplete-follow-up examples side by side | TODO |  | CS5 |  |
