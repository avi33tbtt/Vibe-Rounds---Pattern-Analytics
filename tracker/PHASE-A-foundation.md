# Phase A: Foundation

Status: **OPEN**. Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| A5a | A3 | S | `db.js`: read-write and read-only pools from env, `pg` dependency (PD-2), `REQUIRE_READONLY` flag (fail closed); `--selftest`, test with a stub | TODO |  | §6 | model on Case app |
| A5b | A5a | S | `db-readonly.sql` (read-only role) and a start-up check that the read-only pool cannot write; test with a stub | TODO |  | §6 | copy idea from Case app `db-readonly.sql` |
| A5c | A5a | S | Schema bootstrap runner: ordered, repeatable `IF NOT EXISTS` steps; later rows register their `pa_` tables; test | TODO |  | §6 |  |
| A5d | A5b, A5c | S | Wire into `server.js`: `createApp({ getPool })`, `await app.locals.security.ready()` at start (tables, first admin from env); test | TODO |  | §6 | real-database path goes to the smoke test (L3) |
