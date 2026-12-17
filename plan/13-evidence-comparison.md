## 14. Evidence robustness and comparison (phases U, V)

Goal: can a researcher tell which findings hold up, and compare groups fairly? Builds on §5.2, §5.4, CS2 and CS3; no second engine.

### U. Robustness (first enhancement after the core works)

One base pattern version is recomputed under named variations (PD-27):
- time window (for example 90, 180, 365 days);
- minimum support threshold;
- only patients with adequate follow-up;
- terminology grouping (exact code or hierarchy);
- excluding incomplete clinical dates and other missing data;
- earlier and later dataset versions.

Output: a side-by-side table of which variations change the direction, size or status, and which do not. Report the number of variations and how many could not be run (too few patients). Never pick the best variation; never a single score.

**Evidence profile** on every pattern page, each shown separately (PD-28): statistical strength, distinct patients, date usability, completeness, terminology mapping, robustness, replication, review.

### V. Cohort comparison

- Saved, reusable cohort definitions (canonical JSON and hash, as PD-4).
- A against B, exposed against unexposed, age groups, phenotypes, trajectories.
- Baseline characteristics, outcomes, follow-up, missingness and data quality side by side.
- Absolute and relative effects with uncertainty; denominators and small-cell rule (PD-10).
- Labelled **crude** (PD-29). Overlap between cohorts is counted and shown.
