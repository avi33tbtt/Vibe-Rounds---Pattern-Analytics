## CS1. Cascade: scope, order, reuse

Cascade is a module inside Pattern Analytics (PD-19), not a separate app. It finds how clinical elements relate across patients and time, finds recurring sequences, and keeps them as reviewable, shareable patterns. It reuses the FHIR import, terminology, contextual elements (§5.1), statistics (`stats.js`), registry and data-quality report. No second data pipeline.

Menu groups: **Discover** (pairs, temporal, repeated, unexpected, patient anomalies), **Cascades** (multi-step, branching, recurring, population trajectories), **Test Your Cascade**, **Verification**, **Registry**.

Scope modes in v1: Conditions (Condition to Condition), Observations (Observation to Observation), Mixed (both ways). Medications and procedures later, in the same engine.

Build order (PD-21): shared foundation (A, B, C0 to C2), then **Test Your Cascade** (N), then automatic discovery (C, O, P, Q), views (R), AI review and registry, sharing, incremental discovery (T).

### Reuse map (from file headers only on 2026-12-16; row M1 reads the code and confirms)

| Need | Existing code | Use |
|------|---------------|-----|
| Population pathway after a diagnosis | cohort `pathways.js` | basis for sequence counting and the pathway view |
| Repeats within one patient | Case app `case-patterns.js` | basis for recurrence |
| Time rules (before, after, within days) | `pattern-query.js`, `pattern-blocks.js` | basis for the hypothesis model |
| Plain-English question to query | cohort `pattern-ask.js` | later, for hypotheses |
| One patient's graph drawing | Case app `patient-graph-view.js` | idea for the cascade graph |
| Element layer, quality | planned `cce.js`, `cce-quality.js` (B4 to B7) | the one quality engine; none is built in this repo yet |

No existing "test a cascade against data" feature was found by a text search of either app, so phase N builds it.
