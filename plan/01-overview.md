## 1. What the app is (one paragraph)

Pattern Analytics takes FHIR data and turns it into **reviewed, reusable clinical pattern knowledge**. It discovers statistical relationships and anomalies in a dataset (associations, sequences, temporal relationships, unexpected findings), stores each one as a **versioned pattern** in a **Pattern Registry** with full provenance, passes it through an **AI review** and a **human review**, **revalidates** it when new data arrives, relates patterns to each other, and lets a pattern (with optional supporting evidence) be **shared as a research package** so others can evaluate or replicate it. The pipeline: raw patient data, discovered relationships, reviewed knowledge, reusable analytical intelligence, independent validation.

Idea in one line: **FHIR (structure) + terminology (meaning) + context + time = a Contextual Clinical Element; patterns are computed over those elements and kept as knowledge.**

## 3. Questions and answers (all answered 2026-12-16: the default was accepted for every row)

| # | Question | Accepted answer |
|---|----------|---------|
| 1 | Same database as the cohort app? | Separate database, same `fhir_*_<batch>` shape (PD-3). |
| 2 | Pattern ID format | `PAT-` plus 6 digits, assigned by a database sequence. |
| 3 | First data to demo on | The synthetic DM2 / HTN / CKD bundles from the cohort app fixtures; row C0 builds a small planted-pattern fixture so every algorithm has a known right answer. |
| 4 | Is case-level sharing wanted in v1? | Built late (phase I, rows I8 to I10), off by default, and `LOCKED` until the owner says "start phase I-cases" (the default is accepted, and that phase still needs its own go-ahead). |
| 5 | Validation network: files only, or live exchange? | Files only in v1 (import an evaluation result file against a package checksum). Live exchange is out of scope. |
| 6 | Second reviewer required? | Off by default (PD-18); switch in `.env`. |
