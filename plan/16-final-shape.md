## 17. Final shape (PD-31 to PD-34)

**Product:** ask a clinical question of FHIR data, get a traceable answer that says how sure the data lets us be, keep it as a versioned pattern, and test it again on other data. Associations only (PD-9).

**Value is not yet shown.** Synthetic data can only show that the app finds what was planted and does not report what was not. Clinical or research value needs approved de-identified data, a clinician and a statistician.

### Flagship question
In patients with diabetes, is repeated hypertension followed by CKD, and after how long? (demo wording and codes, PD-8)

One path: import, elements, test the question, check data quality and strata, save the pattern, report, rerun on a second dataset.

### Synthetic data for it (row C15)
Seeded generator, two datasets A and B, with known answers in `expected.json`:
- a planted sequence, present in both;
- a pair with no effect;
- a pair linked only through age, which stratification must expose;
- missing and imprecise dates, short follow-up, duplicates;
- one effect present in A and absent in B.

### Answer states (PD-32, row N8)
`found`, `not_found` (enough data, no association), `inconclusive`, `insufficient_data`, `insufficient_follow_up`, `unusable_dates`. A missing record is never "did not happen". The thresholds are run parameters.

### Bias checks (PD-33, row N12)
Crude result beside strata of age band, sex, number of encounters and observation length. Show when strata disagree with the crude figure. Also show the reverse order count. No adjusted model. Confounding by indication is listed as a limitation, not solved.

### Releases
| Release | Contents | Done when |
|---|---|---|
| R1 Flagship | B, M, N, D1 to D3 | row N11 passes on datasets A and B |
| R2 Trusted knowledge | rest of D, F, E, I, J, L | reviewed pattern shared and re-evaluated from a file |
| R3 Discovery | C, G, O, P, Q, R, S, H, T | §12 and CS7 pass (with R1 and R2 this is v1) |
| R4 Research depth | U, V, W, X | workbench report and cross-dataset comparison |
| Later | Y, Z, K, I-cases | only if a user of R1 to R4 asks for them |

No new algorithms are added by this section.
