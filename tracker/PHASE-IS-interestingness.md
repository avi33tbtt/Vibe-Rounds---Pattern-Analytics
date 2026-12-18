# Phase IS: Interestingness Score (triage rank, CS8, PD-36)

Status: **LOCKED** (waits for "start phase IS"; after C and D). Rules: `TRACKER.md`. Ref files: `PLAN.md` table. The score orders investigation; it is never a finding, status or confidence (PD-28). Missing evidence is `null` = Not yet assessed, never 0.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| IS1 | C4, C6 | S | `interest.js` part 1: pure scorers 0..1 or null for strength (effect, interval, q), distinct-patient support (log), temporal consistency; hand-computed tests | LOCKED |  | CS8 | small-cell candidates get no score |
| IS2 | IS1, D3 | S | `interest.js` part 2: novelty (registry and knowledge match), data quality (from `cce-quality.js`), confounding risk (strata, reverse order); null when no input | LOCKED |  | CS8 | PD-33 |
| IS3 | IS2 | S | `interest.js` part 3: reproducibility and plausibility scorers read G, U, F and E evidence, null until present; `score()` = weighted mean of assessed components plus coverage; tie order; selftest | LOCKED |  | CS8 | missing is never 0 |
| IS4 | IS3, C12 | S | Planted-fixture test: strong over null and age-only pairs; missing-vs-failed replication; unchanged by adding a null; 5,000 candidates, top 20 hold every planted pattern | LOCKED |  | CS8, CS7 | PD-34 |
| IS5 | IS3, C12 | S | `pa_interest` table (append-only, nulls kept, weights, formula_version), `GET /api/runs/:id/ranked`; permission, audit, no patient data | LOCKED |  | CS8, §6 | one endpoint family |
| IS6 | IS5, C14 | S | Discover list: "Investigate first" sort beside q-value, top 20 with show all, eight bars, hatched Not yet assessed, coverage, one-line reason, banner | LOCKED |  | CS8, §8 | demo-weights banner |
| IS7 | IS5, D7 | S | Registry and pattern page: score history, recompute when revalidation, review or robustness evidence lands; static check that the score is absent from status, evidence profile and sharing | LOCKED |  | CS8, PD-28 | PD-5 |
