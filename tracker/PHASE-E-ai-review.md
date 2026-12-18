# Phase E: AI review

Status: **OPEN** (waits for "start phase E"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| E2d | E2c | S | Same file, `POST /api/patterns/:id/ai-result`: needs a stored preview hash, runs `checkOutput`, appends the row (a bad reply is an error row, never a pass), returns flags; stub-model test | TODO |  | §10, §5.5 | never calls a model |
| E3 | E2 | M | Browser panel: PDISC-1 disclaimer and acceptance, endpoint/key/model settings (browser only), preview, send, result card | TODO |  | §8, §9 |  |
| E4 | E3 | S | Stale rule: an AI review is marked stale when the evidence run or version changes; lifecycle uses only non-stale reviews; test | TODO |  | §5.3 |  |
