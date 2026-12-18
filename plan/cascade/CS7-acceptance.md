## CS7. Acceptance tests (synthetic data with planted answers)

| Test | Expected | Row |
|------|----------|-----|
| Diabetes + HbA1c | association found | C4 |
| Obesity before HTN | correct order | C6 |
| HTN + repeated BP | recurrence differs from reading count | P2 |
| Obesity to HTN to CKD | three-step sequence found | N2, O3 |
| Headache + HTN | judged against baseline | Q1 |
| One patient's odd combination | patient anomaly only | Q2 |
| Missing dates | excluded from time analysis, reason shown | N2 |
| Duplicate import | counts unchanged | M3 |
| Incomplete follow-up | reported separately | N2 |
| New data | pattern revalidated | G1, T1 |
| Shared pattern | correct version and evidence | S3 |
| No-effect pairs | not marked supported | C4, O3 |
| Strong planted pattern among 5,000 candidates | in the top 20 by Interestingness Score (CS8) | IS4 |
| Reproducibility and plausibility not yet assessed | score not lowered; shown as Not yet assessed | IS4 |

A cascade counts as complete when all pass. Left out of v1: deep-learning prediction, automated causal inference, treatment recommendations, autonomous decisions, real-time alerts, distributed mining.
