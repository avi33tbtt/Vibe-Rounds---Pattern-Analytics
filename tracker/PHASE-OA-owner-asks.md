# Phase OA: Owner asks (2026-12-19): patient data explorer, any order

Status: **OPEN**. Rules: `TRACKER.md`. Ref files: `PLAN.md` table. Placed before R on purpose ("next task" from the owner); R3b follows.
Explorer model: the Clinical Analytics app's Patient data explorer (list, one patient, timeline), here over one batch's case ids from `cce_<batch>`; no names. Any order: today a cascade is tested in the order given, and Test Your Cascade already lists the other orders side by side; this adds one more view, all steps in any order.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| OA4c | OA4a | S | Open in explorer from the Elements and Discover case lists (switch tab, open that case in that batch); UI tests | TODO |  | §8 | UI part 2c |
| OA4d | OA3 | S | Explorer list: Download CSV and Copy of the case ids on the page (formula-safe, same helpers as Elements); UI tests | TODO |  | §8 | UI part 2d |
| OA5 | | S | Pure `cascade-anyorder.js` (selftest): patients with all 2 to 4 steps inside the window in any order, the order each followed, tally per order (first occurrences), spread of the whole span; small cells masked (PD-10); tests | TODO |  | CS4 | new method, no cause |
| OA6 | OA5 | S | Add an `any_order` block to the Test Your Cascade result and job (rule 10), masked, no new endpoint family; 3 route tests, no database | TODO |  | CS4 | heavy: job |
| OA7 | OA6 | S | Test Your Cascade page: Try any order: patients with all steps in any order next to the ordered result, orders ranked with share, Use this order puts it in the steps (nothing runs by itself); UI tests | TODO |  | CS4 | UI |
