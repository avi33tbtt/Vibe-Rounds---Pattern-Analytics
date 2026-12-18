## CS8. Interestingness Score (PD-36): which patterns to investigate first

**Problem.** A run can return thousands of candidates. A q-value alone ranks by statistical significance, which favours huge, dull, well-known associations. The researcher needs the 20 worth investigating before the other 4,980.

**What it is.** A *triage rank* for investigation order. It is not a confidence, truth, validity or discovery score (PD-28 stands). It never sets a status (PD-5), never appears in the Evidence profile, never enters a sharing package, and never feeds Human Verified. Banner on every view: "Prioritises investigation. Does not declare a discovery."

### Eight components, each shown separately beside the rank
| # | Component | Taken from | Higher is more interesting when |
|---|-----------|------------|---------------------------------|
| 1 | Strength of association | lift, odds ratio or effect size with its interval; q after FDR (CS3, PD-11) | effect is large and the interval is clear of no effect |
| 2 | Supporting patients | distinct patients (not repeats), log-scaled, after the small-cell rule (PD-10) | more distinct patients, with diminishing return |
| 3 | Temporal consistency | direction ratio, share of patients in the same order, stable interval (CS2) | same order and similar gap across patients and strata |
| 4 | Novelty | no match in the registry or knowledge list (PD-8 content); not a trivial parent or child of a saved pattern | unlike what is already saved or known |
| 5 | Reproducibility | revalidation (G) and other-dataset runs (X), robustness variations (U) | holds on other data or variations |
| 6 | Clinical plausibility | human review (F) and AI review (E) notes, shown as reviews, not as a number from AI | a reviewer judged it plausible |
| 7 | Data quality | `cce-quality.js` report: usable dates, follow-up, mapped codes, duplicates | few exclusions, good follow-up |
| 8 | Confounding risk | strata disagreeing with the crude figure, reverse-order count, age-only link (§17, PD-33) | strata agree (a **risk**, so high risk lowers the component) |

Each component is 0 to 1, or **Not yet assessed**.

### Missing evidence is not zero (the key rule)
- A component with no evidence is `null`, shown as **Not yet assessed**. It is never 0, never imputed, never averaged in as a middle value.
- The score is the weighted mean of the *assessed* components only. Beside it, always show **coverage**: "5 of 8 assessed".
- Adding evidence moves a component from "not assessed" to a value. A new, unreplicated discovery is therefore not pushed down for lacking reproducibility or review. An *assessed* poor value (replication tried and failed) does lower it.
- Components 1 and 2 are always assessable for a candidate that passed the miner. A candidate suppressed by the small-cell rule gets no score and is listed as suppressed.
- Ties: higher coverage first, then more distinct patients. The view can filter on minimum coverage; the default shows all.

### Weights and records
- Demo weights are run parameters (not clinical truth, PD-8), stored with every score with a `formula_version`. Changing weights makes a new score record, never an edit (append-only, PD-7).
- Table `pa_interest` (run id, candidate or pattern version, components JSON with nulls, weights, formula version, score, coverage, computed at). Counts only, no patient data.
- Recomputed when new evidence lands (revalidation, review, robustness run); the earlier records stay.

### View
Discover and Registry lists get a sort "Investigate first" beside "By q-value". Default view: top 20, with "show all". Each row: rank, score, coverage, eight small bars (grey hatched for Not yet assessed), a one-line reason ("strong, 412 patients, same order in all strata; not yet replicated"). Confounding and quality flags stay visible, not hidden in the score.

### Acceptance (planted fixtures)
- Strong planted pattern ranks above the no-effect and age-confounded pairs.
- Same pattern with reproducibility and plausibility unassessed scores the same as without those two components, and not below an otherwise identical pattern whose replication was assessed as *failed*.
- Switching a component from missing to 0 lowers the score; from missing to a value never reads as a drop caused by missing data.
- 5,000 synthetic candidates: top 20 contain every planted true pattern, and the order is stable on rerun.
- A small-cell candidate has no score and no count leaks through the components.
