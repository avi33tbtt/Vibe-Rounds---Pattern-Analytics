# Phase E: AI review

Status: **OPEN** (waits for "start phase E"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| E2 | E1 | M | `pa_review_ai` table; route `POST /api/patterns/:id/ai-preview` and `/ai-result`; master switch, consent check, preview hash, audit; stub-model test | TODO |  | §9, §10 | model on Case app F-phase |
| E3 | E2 | M | Browser panel: PDISC-1 disclaimer and acceptance, endpoint/key/model settings (browser only), preview, send, result card | TODO |  | §8, §9 |  |
| E4 | E3 | S | Stale rule: an AI review is marked stale when the evidence run or version changes; lifecycle uses only non-stale reviews; test | TODO |  | §5.3 |  |
