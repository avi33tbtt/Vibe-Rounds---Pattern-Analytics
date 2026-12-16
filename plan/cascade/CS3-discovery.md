## CS3. Discovery methods and parameters

All statistics deterministic and crude (PD-9). The LLM never mines.

| Capability | Method in v1 | Rows |
|------------|--------------|------|
| A co-occurrence | §5.2 association: support, confidence, lift, odds ratio, q | C3, C4 |
| B temporal association | §5.2 sequence, plus CS2 windows and outcomes | C5, C6, O1 |
| C multi-step cascades (2, 3, more steps; branching; shared sub-sequences; repeated elements) | PrefixSpan written in the repo (PD-23), low support pruned early, maximum length 4 (demo) | O2 to O5 |
| D recurrence | episode rules (CS2) | P1 to P3 |
| E unexpected relationships | observed against expected, within age and sex strata; ranked by evidence then novelty | C9, Q1 |
| F patient anomalies | median/MAD, rare combinations, difference from comparable patients. Never a population finding (PD-26) | C10, Q2, Q3 |

Numeric pairs: Spearman and Pearson on change within patient (O6). Deferred: Isolation Forest, regression, survival analysis, causal inference (PD-23).

### Parameters (stored with every run, demo values from §5.2 unless stated)
- Population: dataset or cohort, minimum eligible patients, age and sex strata.
- Time: window, direction (forward, backward, both), minimum interval, maximum step gap.
- Recurrence: minimum repeats, minimum distinct episodes, repeat window, episode gap.
- Statistics: minimum support, confidence, lift, significance, FDR correction.
- Anomaly: sensitivity, minimum reference population, comparable-patient grouping.

These never substitute for each other: **minimum supporting patients** counts distinct patients; **minimum repeats** counts within one patient; **support** is a proportion of the eligible population; **confidence** is P(B given A). 100 patients once differs from 10 patients ten times, so both numbers are shown.
