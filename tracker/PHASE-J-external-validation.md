# Phase J: External validation

Status: **LOCKED** (waits for "start phase J"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| J1 | I4 | S | `eval-file.js`: result file schema and checker (hash must match a version), `--selftest` | LOCKED |  | §7 |  |
| J2 | J1 | S | `pa_external_eval` table, route `POST /api/external-evals` (permission, audit); mismatch rejected; test | LOCKED |  | §6, §10 |  |
| J3 | J2 | M | Validation tab and pattern-page track: discovered, AI reviewed, human verified, shared, replicated or not replicated per dataset; PD-16 separation | LOCKED |  | §7, PD-16 |  |
| J4 | J3 | M | Re-use: "evaluate a package" helper that runs the same pattern definition on a local dataset and writes a result file others can send back | LOCKED |  | §7 | uses `revalidate.js` |
