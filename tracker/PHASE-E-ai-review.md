# Phase E: AI review

Status: **OPEN** (waits for "start phase E"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| E2c | E2a, E2b | S | `ai-review-routes.js` `POST /api/patterns/:id/ai-preview`: switch and consent checks, builds the E1 request from the current version and latest run, stores its hash, returns request, schema, hash; wired in `server.js`; ids-only audit; stub test | TODO |  | §10, §9 | audit rule and permission exist in security.js |
| E2d | E2c | S | Same file, `POST /api/patterns/:id/ai-result`: needs a stored preview hash, runs `checkOutput`, appends the row (a bad reply is an error row, never a pass), returns flags; stub-model test | TODO |  | §10, §5.5 | never calls a model |
| E3 | E2 | M | Browser panel: PDISC-1 disclaimer and acceptance, endpoint/key/model settings (browser only), preview, send, result card | TODO |  | §8, §9 |  |
| E4 | E3 | S | Stale rule: an AI review is marked stale when the evidence run or version changes; lifecycle uses only non-stale reviews; test | TODO |  | §5.3 |  |
