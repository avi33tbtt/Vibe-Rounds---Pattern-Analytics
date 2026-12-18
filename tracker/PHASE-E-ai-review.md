# Phase E: AI review

Status: **OPEN** (waits for "start phase E"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| E2a | E1 | S | `ai-review.js`: `pa_review_ai` schema step (append-only, pinned to the CURRENT version and its LATEST evidence run, `status` ok or error, output jsonb, plausibility, model, prompt_version, preview_hash); `appendAiReview`; `aiReviews` loader for registry `reviews.ai`; `--selftest`; test (model on human-review.js) | TODO |  | §6, §5.5 |  |
| E2b | E1 | S | `ai-review-gate.js`: master switch (`LLM_PATTERN_REVIEW_ENABLED`, default off), PDISC-1 text and version, per-session acceptance, preview hash store bound to session, pattern, version and run (short expiry, size cap); pure with stubs; `--selftest`; test | TODO |  | §9, PD-13 | acceptance is sent with ai-preview, so no new route |
| E2c | E2a, E2b | S | `ai-review-routes.js` `POST /api/patterns/:id/ai-preview`: switch and consent checks, builds the E1 request from the current version and latest run, stores its hash, returns request, schema, hash; wired in `server.js`; ids-only audit; stub test | TODO |  | §10, §9 | audit rule and permission exist in security.js |
| E2d | E2c | S | Same file, `POST /api/patterns/:id/ai-result`: needs a stored preview hash, runs `checkOutput`, appends the row (a bad reply is an error row, never a pass), returns flags; stub-model test | TODO |  | §10, §5.5 | never calls a model |
| E3 | E2 | M | Browser panel: PDISC-1 disclaimer and acceptance, endpoint/key/model settings (browser only), preview, send, result card | TODO |  | §8, §9 |  |
| E4 | E3 | S | Stale rule: an AI review is marked stale when the evidence run or version changes; lifecycle uses only non-stale reviews; test | TODO |  | §5.3 |  |
