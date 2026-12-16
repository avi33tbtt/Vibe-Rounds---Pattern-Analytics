## 12. Done means (v1, phases A to H plus I1 to I7 and L)

1. A planted-pattern fixture is discovered with the expected counts and statuses, and the no-effect pairs are not marked supported.
2. A pattern can be saved as Draft, AI reviewed (stub in tests), human reviewed, and revalidated on a second dataset version, with every earlier row still present and unchanged.
3. The three statuses are stored and shown separately; no code path lets the AI step set a human or statistical status; Human Verified never appears without reviewer, time, version and run id.
4. Small cells (<5) never appear in the UI outside the signed-in owner's view, nor in any package.
5. A mode 1 and a mode 2 package export with a checksummed manifest; case-level export stays gated off and refuses every unsafe path in its tests.
6. `docs/KNOWN-LIMITS.md` and `docs/SECURITY-REVIEW.md` exist and say what the app does not guarantee.

## 13. What I verified and what I did not

Verified while writing this plan: the two reference repos cloned, their plan and tracker conventions (Case app `CASE_APP_PLAN_AND_TRACKER.md`, `DECISIONS.md`; cohort app `PLAN.md`, `PATTERNS_TRACKER.md`), the `fhir_*_<batch>` table shape, the `reviewer` role and `patterns:review` permission in the cohort app's `security.js`, and the existing `pattern-blocks.js` and `pattern-query.js` modules. Not verified: that every copied module runs standalone without its neighbours (row A3, A4, B1 and B3 find out and split if not); the choice of statistical thresholds (demo values, owner and a clinician or statistician should review them); whether any chosen zip approach needs a dependency (row I3).
