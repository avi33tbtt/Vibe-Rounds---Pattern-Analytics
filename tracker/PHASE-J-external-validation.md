# Phase J: External validation

Status: **LOCKED** (waits for "start phase J"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| J1 | I4 | S | `eval-file.js`: result file schema and checker (hash must match a version), `--selftest` | LOCKED |  | §7 |  |
| J2 | J1 | S | `pa_external_eval` table, route `POST /api/external-evals` (permission, audit); mismatch rejected; test | LOCKED |  | §6, §10 |  |
| J3 | J2 | M | Validation tab and pattern-page track: discovered, AI reviewed, human verified, shared, replicated or not replicated per dataset; PD-16 separation | LOCKED |  | §7, PD-16 |  |
| J4 | J3 | M | Re-use: "evaluate a package" helper that runs the same pattern definition on a local dataset and writes a result file others can send back | LOCKED |  | §7 | uses `revalidate.js` |
