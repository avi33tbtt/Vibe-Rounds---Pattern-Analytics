## 16. Trajectories, treatments and assistant (phases Y, Z; later releases)

### Y. Trajectories, medications, procedures (same engine, PD-22)

- Trajectory kinds: common, alternative, recurrent, interrupted, divergent, state transitions.
- **Deviation analysis:** patients whose path differs from a comparable reference group with a stated minimum size. Patient-level output only, never a population finding (PD-26).
- Medication start, stop, change and combinations (polypharmacy); changes before lab changes; procedure to outcome sequences.
- Observational only: never presented as treatment effectiveness or a prescribing recommendation (PD-30). The data rules for medication dates and terminology need a decision before Y3.

### Z. Pattern assistant (not a general chatbot)

Answers questions about the Registry, for example: patterns involving CKD, which were replicated or contradicted, what changed after the last import, which hold across time windows.
- Stored evidence only: the question becomes a fixed, validated Registry query; numbers come from the database and each answer links to its pattern and version.
- The model call follows PD-13: off by default, browser-side, aggregate only. No match is answered "no stored evidence".

### Not to be added (PD-30)

General chatbot, deep learning for show, automated diagnosis, treatment recommendations, unvalidated risk prediction, real-time alerts, decorative charts, a second FHIR pipeline, live multi-site collaboration.
