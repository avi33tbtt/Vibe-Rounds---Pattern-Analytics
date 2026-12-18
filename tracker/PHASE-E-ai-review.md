# Phase E: AI review

Status: **OPEN** (waits for "start phase E"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| E3a | E2 | S | Review tab: AI settings (endpoint URL, key, model) kept in page memory only, never stored or sent to this server; `AiSettings.get()` and a validity check (https, or http only for localhost); key field is a password input; test | TODO |  | §8, §9, PD-13 | one small UI section; no browser storage for the key |
| E3b | E2 | S | Review tab: PDISC-1 disclaimer text and the acceptance tick (needed before preview); `AiConsent.accepted()`; a test that the page text equals `DISCLAIMER_TEXT` in ai-review-gate.js, so it cannot drift | TODO |  | §9 | the text is shown before the first preview, so it lives in the page |
| E3c | E3b | S | Review tab: Preview button posts to ai-preview for the open pattern (sends `accept_disclaimer`), shows the exact request as read-only text with hash and run id; refused, switched-off and no-evidence states; textContent only; test | TODO |  | §8, §10 | `AiPreview.last()` holds request, schema, hash for the send step |
| E3d | E3a | S | pure helper in the page script (`AiWire`): build the model request body from the preview (instructions, input, schema) and settings, and pull the reply text out of the model's answer; stub tests, no network | TODO |  | §9, PD-13 | assumes an OpenAI-compatible chat completions body with a Bearer key; the owner can change this |
| E3e | E3c, E3d | S | Review tab: Send button calls the model from the browser with the previewed request, then posts `preview_hash`, model and reply to ai-result; progress, cancel, network and parse failure states; stub fetch test | TODO |  | §8, §10 | the browser never sends patient data: the request is the aggregate preview |
| E3f | E3e | S | Review tab: result card from the ai-result answer (plausibility, flags, errors, ok or error row), labelled advisory; refreshes the F3c AI panel and the timeline; never touches the decision form; test | TODO |  | §8 | reuse ReviewTimeline.show and the F3c panel |
| E4 | E3 | S | Stale rule: an AI review is marked stale when the evidence run or version changes; lifecycle uses only non-stale reviews; test | TODO |  | §5.3 |  |
