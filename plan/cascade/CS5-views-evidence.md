## CS5. Views, evidence and data quality

Four views:
1. **Pattern table:** pattern, patients, relationship type; a row opens the evidence page.
2. **Cascade graph:** node size = patients, edge width = strength, arrow = order type, never cause. Click node or edge for figures; filter by type and window; expand a node. SVG, no dependency, with a text alternative.
3. **Timeline:** first and later occurrences, repeats, gaps, share of patients at each transition.
4. **Example trajectories:** patients matching, not matching, and with incomplete follow-up, side by side. Signed-in and authorised only.

Every result shows its denominators, not only a percentage (for example 1000 in the dataset, 300 with obesity, 120 later HTN, 180 with none recorded), split by the CS2 outcomes.

Quality report: usable clinical dates, incomplete follow-up, missing codes, invalid or incompatible units, duplicates and conflicts, short observation periods, exclusions with reasons. It comes from `cce-quality.js`; Cascade has no calculator of its own.
