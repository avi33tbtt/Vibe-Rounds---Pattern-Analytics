# Phase O: Cascade discovery

Status: **OPEN** (waits for "start phase O"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| O5c | O5b | S | `discover-routes.js`: cascade kind through `/api/discover` (mode, gaps and window read by `readRunParams`, audit keeps kinds only), `/api/discover/records` answers NO_DRILLDOWN for cascade (counts only, patient steps stay inside the job); fake-pool route tests, permission and audit checks | TODO |  | CS3 |  |
| O5d | O5c | S | `index.html` Discover tab: Cascade kind (name, order, demo values equal to `DEMO_PARAMS`), mode select (Conditions, Observations, Mixed), optional gap inputs, one summary line of the masked result (cascades found, tested, supported; counts only, cascade views are phase R); `discover-ui` tests; also turns `discover-ui` tests 2 and 8 green again (red since O4a: the page has no cascade demo values, and `mode` joins them in O5b) | TODO |  | CS3 |  |
| O6 | C1, M3 | S | Numeric change relationships (Spearman, Pearson) with units checked | TODO |  | CS3 |  |
