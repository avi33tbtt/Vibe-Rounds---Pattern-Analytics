# Phase PF: Speed, elements and batch summaries

Status: **OPEN**. Read paths over a batch that never changes after import: measure, split, slim, cache. Rules: `TRACKER.md` (rule 10). Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| PF9 | PF8, PF3 | S | `elements-routes.js` serves from the summary when its hash is current, else live; reply says `cached` and `computed_at` | TODO |  | §4 | Never serve a stale hash |
