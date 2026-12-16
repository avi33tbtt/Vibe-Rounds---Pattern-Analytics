# Phase N: Test Your Cascade

Status: **LOCKED** (waits for "start phase N"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| N1 | C2, M4 | S | `cascade-def.js`: hypothesis definition (2 to 4 steps), validator, hash | LOCKED |  | CS4 |  |
| N2 | N1, M3, C0 | M | `cascade-test.js`: per-patient step matching; complete, partial, alternative, excluded counts; intervals | LOCKED |  | CS4 | planted tests incl. missing dates, follow-up |
| N3 | N2, C1 | S | Strength and uncertainty against patients without step 1; small cells; alternative orders | LOCKED |  | CS4 |  |
| N4 | N3 | S | Route `POST /api/cascade/test`: permission, audit, test | LOCKED |  | CS4 | add to ROUTE_PERMISSIONS |
| N5 | N4, B8 | M | Test Your Cascade tab: step builder, window, results with denominators and quality | LOCKED |  | CS4 |  |
| N6 | N5 | S | Supporting and contradicting example patients (signed-in, capped) | LOCKED |  | CS5 |  |
| N7 | N6, D2 | S | Save a tested cascade as Draft (kind `hypothesis`, "pre-specified") | LOCKED |  | CS6 |  |
