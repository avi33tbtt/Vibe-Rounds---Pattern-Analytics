## 15. Research workbench and cross-dataset knowledge (phases W, X)

### W. Workbench (extends Test Your Cascade, CS4)

A question is population, exposure, comparator, outcome, time window and method, converted to a reproducible canonical definition. Needs no SQL.
- Templates, saved questions, history, compare several hypotheses, save results to the Registry.
- "Pre-specified" or "exploratory" is recorded when the question is saved; a change after seeing results makes a new version.
- **Research report** (HTML and CSV; PDF later): question, cohort and criteria, dataset version and provenance, terminology mappings, methods and parameters, effects and uncertainty, missingness, sensitivity, limitations, review history, replication status, reproducibility manifest. Same definition and dataset version must give the same numbers. Exports follow PD-10 and PD-14.

### X. Cross-dataset (files only, as answer 5)

Uses the package and result files of phases I and J; no live connection between sites.
- Compare effect size, direction, time window and population mix between datasets.
- Classify: consistent, site-specific, sensitive to population or coding, contradictory, inconclusive.
- Contradictions are listed, never replaced by the newest result (PD-28).
- Cross-Dataset Pattern Map and a navigable graph over `pa_relation`, where every edge opens its evidence.
