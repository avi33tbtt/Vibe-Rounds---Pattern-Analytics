# Phase E: AI review

Status: **LOCKED** (waits for "start phase E"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| E1 | D3 | S | `ai-review-schema.js`: input builder (aggregate only), output JSON schema, checker (shape, codes in input, causal-phrase flag); `--selftest` with good and bad replies | LOCKED |  | §5.5, PD-13 |  |
| E2 | E1 | M | `pa_review_ai` table; route `POST /api/patterns/:id/ai-preview` and `/ai-result`; master switch, consent check, preview hash, audit; stub-model test | LOCKED |  | §9, §10 | model on Case app F-phase |
| E3 | E2 | M | Browser panel: PDISC-1 disclaimer and acceptance, endpoint/key/model settings (browser only), preview, send, result card | LOCKED |  | §8, §9 |  |
| E4 | E3 | S | Stale rule: an AI review is marked stale when the evidence run or version changes; lifecycle uses only non-stale reviews; test | LOCKED |  | §5.3 |  |
