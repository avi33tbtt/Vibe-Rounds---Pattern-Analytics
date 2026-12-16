## 5. The core design

### 5.1 Contextual Clinical Element (CCE)

One row per clinical fact, built from the imported resources:

```
{ patient, encounter, resource ('Condition'|'Observation'|'MedicationRequest'|'Procedure'|'Encounter'|...),
  system, code, display,                 // terminology
  value_num, unit, value_code, flag,     // context (lab values, flags from lab-ranges.js)
  t, t_kind ('effective'|'onset'|'recorded'|'encounter'), t_precision, t_end,   // time
  source_ref }                           // resource id, for drill-down and provenance
```

A view `cce_<batch>` is built per batch. Rules: the **primary time** of each resource type is fixed in one table (`cce-time.js`, owner-reviewable) and the chosen kind is always carried; missing time is kept as `t = null` and counted in the missingness report, never guessed. Terminology: codes are compared within the same system; cross-system equivalence only through a loaded link table and shown as such.

### 5.2 Pattern kinds and algorithms (crude statistics only, PD-9)

| Kind | Question | Method (v1) | Output |
|------|----------|-------------|--------|
| Association | Do A and B occur together in the same patients more than expected? | 2x2 table over patients, support, confidence, lift, odds ratio with 95% CI (Woolf, Haldane correction), Fisher exact when any cell < 10; FDR (Benjamini-Hochberg) across the run | counts, effect sizes, q |
| Sequence | Does B follow A? | Per patient first A then first B after A within window W; counts A-then-B, B-then-A, simultaneous (day precision), neither; ratio and exact sign test on ordered pairs | ordered counts, direction ratio |
| Temporal | How do values or events change around an event? | Pre/post windows around an anchor (diagnosis, drug start): median change in a lab, rate of events before vs after, time-to-event distribution summaries | window stats, n per window |
| Anomaly (unexpected) | Which pairs are unexpectedly frequent or rare, or which patient timelines are outliers? | Observed vs expected from marginals (standardised residual), rare-combination listing; patient-level outliers by value or interval z-score on a robust scale (median/MAD) | ranked list with counts |

Default thresholds (all **demo values**, stored in run parameters, never hard-coded): minimum 20 exposed patients, minimum cell 5, q < 0.05, lift >= 1.5 (or <= 0.67), window 365 days, minimum 70% of patients with a usable time for temporal kinds. Every run stores: dataset batch(es), dataset version (batch id plus row counts and a data hash), algorithm name and version, parameters, number of tests, start and end time, and who ran it.

Statistical status values: `supported`, `weak`, `unsupported`, `insufficient_data`, `not_run`.
