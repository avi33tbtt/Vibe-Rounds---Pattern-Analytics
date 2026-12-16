# Phase L: Hardening and docs

Status: **LOCKED** (waits for "start phase L"). Plan sections: see the Ref column (read only those, via `sed -n`). Rules, size guard and split rule: `TRACKER.md` (read that first).

**Size column:** `S` = fits one session, build it. `M` or `L` = **split first** (this session only edits this file: parent row becomes `SPLIT`, add child rows `<id>a`, `<id>b` ... each `S`; deliver the updated file and stop). Never build an M or L row directly.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| L1 | D6 | S | `docs/KNOWN-LIMITS.md`: crude statistics, no adjustment, coding bias, what Human Verified means | LOCKED |  | PD-8, PD-9 |  |
| L2 | I4 | S | `docs/SECURITY-REVIEW.md`: what can leave the server, threats, non-guarantees, de-identification limits | LOCKED |  | PD-14, PD-15 |  |
| L3 | D6 | M | Smoke test `npm run smoke` and `e2e-pattern.js`: import fixture, discover, save, AI stub, human review, revalidate, package | LOCKED |  |  | needs `SMOKE_DATABASE_URL` (throwaway DB) |
| L4 | L3 | M | `docs/DEPLOY.md` (Render, env variables, read-only role, first admin), screenshots, README finish | LOCKED |  |  |  |
| L5 | L4 | M | Accessibility and mobile pass on every tab (390 px, 1280 px, light, dark) | LOCKED |  | §8 |  |
