# Old log lines (write only)

| 2026-12-19 | AI-SET | pushed direct | Owner ask: AI settings get Save (browser storage, key as plain text, said on page), Test connection (one tiny request, plain errors) and Clear saved; storage confined to one block; 9 tests. Next: R2d. |
| 2026-12-19 | R2c | pushed direct | R2c: cascade graph part 3: click, Enter or Space on a node or edge shows patients, share of the parent, status, q and table beside the graph (hidden stays hidden), 5 UI tests. Next: R2d. |
| 2026-12-19 | EL-AI | pushed direct | Owner ask: browser-side AI provider presets (OpenRouter, Gemini, ChatGPT, Claude) and an Elements assistant suggesting 2 to 4 element combinations, case ids, send to cascade; 11 tests. Next: R2c. |
| 2026-12-18 | M2 | pushed direct | CS2 fields added at the end of cce_<batch>; tests pass on PostgreSQL 16. Older batches get them on their next import. Next: M3. |
| 2026-12-18 | M1 | pushed direct | docs/CASCADE-REUSE.md: what to adapt or build new, and which resources import; no code. |
| 2026-12-18 | B9b | pushed direct | Elements tab: lab flag and range source columns, demo ranges labelled; tests pass. |
| 2026-12-18 | B9 | pushed direct | Lab flag counts (copied lab-ranges.js, demo labelled) in elements route; tests pass on PostgreSQL 16. Tab columns split to B9b. Next: B9b. |
| 2026-12-18 | B8a-B8c | pushed direct | Audit rule, element routes, Elements tab; tests pass on PostgreSQL 16; .env.example REQUIRE_READONLY=false. Next: B9. |
| 2026-12-18 | B8 | pushed direct | Split B8 into B8a to B8c (audit rule, routes, tab); tracker only, no code. Next: B8a. |
| 2026-12-18 | B12 | pushed direct | cce-time.js keeps years 0001 to 0099; selftest and tests pass, matches cce-sql.js on PostgreSQL 16. Next: B8. |
| 2026-12-18 | B11 | pushed direct | import creates cce_<batch> in the same transaction; route tests pass on PostgreSQL 16. Next: B12. |
| 2026-12-18 | B10 | pushed direct | cce.js component elements (BP systolic, diastolic); selftest and 9 tests pass on PostgreSQL 16. Next: B11. |
| 2026-12-16 | DECISIONS | pushed direct | Owner accepted all proposed decisions PD-1 to PD-18 and the section 3 defaults. Marked ACCEPTED in `PLAN.md`; no code. |
| 2026-12-16 | TRACKER | pushed direct | Tracker split into `TRACKER.md` index and one file per phase under `tracker/`; Size column added. |
| 2026-12-16 | PLAN | pushed direct | `PLAN.md` written. No code yet. |
| 2026-12-16 | A1 | zip pa-A1-2026-12-16 | `DECISIONS.md` (PD-1 to PD-18 accepted), `README.md` skeleton, `.gitignore`, `.env.example`. Docs only; no tests needed. |
| 2026-12-16 | A2 | zip pa-A2-2026-12-16 | Express 5 skeleton: /health, page shell (10 tabs, markers), package.json; deps express and dotenv only. 3 tests + selftest pass. No data routes. |
| 2026-12-16 | A3a | pushed direct | `security.js`, `login.html` copied unchanged from 5536c27 (cmp identical); `docs/COPIED.md` started. Unedited `security.js --selftest` passes (3 sections). |
| 2026-12-16 | A3 | pushed direct | A3 was size M: split into A3a to A3g (copy, roles, route permissions, audit rules, audit tests, wiring, login page). Tracker only, no code. |
| 2026-12-16 | A3d | zip pa-A3d-2026-12-16 | Audit RULES, BODY_KEYS (ids, count only), CAPTURE emptied for this app's actions. audit-rules.test.js 5 pass. Audit selftest still cohort fixtures: fails until A3e. |
| 2026-12-16 | A3c | zip pa-A3c-2026-12-16 | ROUTE_PERMISSIONS now this app's routes (PLAN §10); route-permissions.test.js 10 pass; auth selftest ok. Audit selftest fixtures still cohort: fails until A3e. |
| 2026-12-16 | A3b | zip pa-A3b-2026-12-16 | PD-18 permissions in ROLES; reviewer gets run and ai-review, sharing and external-eval admin only; new `user` role. roles.test.js 5 pass, selftest ok. |
| 2026-12-16 | A3e | zip pa-A3e-2026-12-16 | Audit selftest fixtures now this app's routes and roles; no body or patient field logged (mutation-checked). security.js --selftest passes all 3 sections. |
| 2026-12-17 | A3g | zip pa-A5-2026-12-17 | login.html branded with data-use line, /about link removed; login-page.test.js 2 pass. |
| 2026-12-17 | A5 | zip pa-A5-2026-12-17 | A5 was size M: split into A5a to A5d (pools, read-only role, schema runner, server wiring). Tracker only, no code. |
| 2026-12-17 | ENHANCE | zip pa-enhance-2026-12-17 | Added future locked phases U to Z (29 rows), plan §14 to §16, PD-27 to PD-30. Docs only, no code. |
| 2026-12-16 | CASCADE | pushed direct | Cascade plan and phases M to T added; plan split into plan/; archive under docs/archive/; tools/tracker.js added. |
| 2026-12-16 | A3f | zip pa-A3f-2026-12-16 | security wired into server.js (audit, gate, viewer); case-sensitive routing closes a /API/ gate bypass; auth-wiring.test.js 5 pass; npm test + security selftest ok. |
| 2026-12-17 | A4 | zip pa-A5-2026-12-17 | copy-staleness.test.js and CI workflow added; npm test 29 pass locally, CI not yet run on GitHub. |
| 2026-12-17 | A5a | zip pa-A5c-2026-12-17 | db.js pools, REQUIRE_READONLY fails closed, pg added; 3 tests pass. |
| 2026-12-17 | A5b | zip pa-A5c-2026-12-17 | db-readonly.sql and start-up check; 4 tests pass; checked on PostgreSQL 16: writes and users refused. |
| 2026-12-17 | A5c | zip pa-A5c-2026-12-17 | schema.js bootstrap runner; 3 tests pass; run twice against PostgreSQL 16. |
| 2026-12-17 | B1 | zip pa-B1d-2026-12-17 | B1 was size M: split into B1a to B1d; phase B opened. |
| 2026-12-17 | A5d | zip pa-A5d-2026-12-17 | Server start wires database, first admin and read-only check; phase A done. 2 tests; login checked on PostgreSQL 16. |
| 2026-12-17 | B1a | zip pa-B1d-2026-12-17 | import-core.js and interop/ copied unchanged; 2 tests pass. |
| 2026-12-17 | B1b | zip pa-B1d-2026-12-17 | fhir-tables.js table shape for fhir_*_<batch>; 2 tests pass. |
| 2026-12-17 | B1c | zip pa-B1d-2026-12-17 | fhir-map.js and synthetic bundle fixtures; 2 tests pass. |
| 2026-12-18 | B2 | pushed direct | Split B2 (M) into B2a to B2d (all S); tracker only, no code. Next: B2a. |
| 2026-12-17 | B1d | zip pa-B1d-2026-12-17 | Import route with password lock and attestation; 4 tests; fixtures imported twice on PostgreSQL 16, counts unchanged. |
| 2026-12-18 | B2a | pushed direct | Data tab shell in index.html: batch name, attestation gate, pickers, file list; send stays off. 4 tests pass. |
| 2026-12-18 | B2b | pushed direct | import-client.js: parse JSON/NDJSON, local check, size-limited chunks; selftest and 4 tests pass. |
| 2026-12-18 | B2c | pushed direct | Data tab sends chunks with progress and per-part report; /import-client.js served. 21 tests pass; stubbed run ok. |
| 2026-12-18 | B2d | pushed direct | Retry of failed parts, totals, focusable lines, narrow-screen CSS; 3 route retry tests. 26 related tests pass. B2 done. |
| 2026-12-18 | B3 | pushed direct | Split B3 (M) into B3a to B3c (all S); knowledge.js needs population.js and terminology-files.js. Tracker only. Next: B3a. |
| 2026-12-18 | B3a | pushed direct | Copied terminology.js, terminology-files.js unedited (cohort 5536c27); COPIED.md rows; selftests and 3 tests pass. |
| 2026-12-18 | B3b | pushed direct | Copied population.js, knowledge.js unedited (cohort 5536c27); selftests and 8 tests pass; not wired; analytics.js not copied. |
| 2026-12-18 | B3c | pushed direct | Terminology status strip and GET /api/terminology/status (demo label, counts). 44 related tests pass. B3 done. |
| 2026-12-18 | B4 | pushed direct | cce-time.js: primary-time table, precision parser, compare (same day = simultaneous); selftest and 5 tests pass. |
| 2026-12-18 | B5 | pushed direct | Split B5 (L) into B5a to B5e (all S); tracker only, no code. Next: B5a. |
| 2026-12-18 | B5a | pushed direct | cce-sql.js: SQL for t, t_kind, t_precision, t_end; selftest and 3 tests pass; matched timeOf on PostgreSQL 16. Next: B5b. |
| 2026-12-18 | B5b | pushed direct | cce.js Condition part; selftest and 2 tests pass. Next: B5c. |
| 2026-12-18 | B5c | pushed direct | cce.js Observation part; selftest and 3 tests pass. Next: B5d. |
| 2026-12-18 | B5d | pushed direct | cce.js Encounter part and viewSql; selftest and 4 tests pass. Next: B5e. |
| 2026-12-18 | B5e | pushed direct | cce-pg test from fixtures passes on PostgreSQL 16; skips without SMOKE_DATABASE_URL. Next: B6. |
| 2026-12-18 | B6 | pushed direct | cce.js medication, procedure, immunization, allergy parts; selftest, 5 tests and PostgreSQL test pass. Next: B7. |
| 2026-12-18 | B7 | pushed direct | cce-quality.js missingness counts and dataset version hash; selftest and 2 tests pass on PostgreSQL 16. Next: B8. |
| 2026-12-18 | plan | branch plan-final-shape | Final shape: §17, PD-31 to PD-34 proposed, flagship rows, BP, view and year fixes, phases reordered. Next: B10. |
| 2026-12-18 | M3 | pushed direct | cce-events.js: duplicates counted once, originals kept; repeated-import test passes on PostgreSQL 16. Next: M4. |
| 2026-12-18 | M4 | pushed direct | cascade-time.js: windows, episodes, direction, six outcomes (PD-24); selftest and tests pass. Next: C0. |
| 2026-12-18 | C0 | pushed direct | tools/make-planted.js builds test/fixtures/planted (40 patients, expected.json); 7 tests pass. Next: C1. |
| 2026-12-18 | C2 | pushed direct | pattern-def.js: canonical JSON, validator per kind, SHA-256 definition_hash (PD-4); hash checked against Python; tests pass. Next: C15. |
| 2026-12-18 | C1 | pushed direct | stats.js: 2x2 measures, OR with CI, Fisher, BH-FDR, sign test, median/MAD; hand-computed tests pass. Next: C2. |
| 2026-12-18 | C15 | pushed direct | tools/make-flagship.js: seeded datasets A and B, 200 patients each, planted answers in expected.json; counted independently in tests. Next: N1. |
| 2026-12-18 | N1 | pushed direct | cascade-def.js: hypothesis as sequence definition with cohort require, step rules, alternative orders, neutral wording; scope.require added. Next: N2. |
| 2026-12-18 | N2 | pushed direct | Split N2 into N2a to N2d (matcher, classification, intervals, batch test); tracker only, no code. Next: N2a. |
| 2026-12-18 | N2a | pushed direct | cascade-match.js: per-patient step matching, k-th episode time, unit-exact value rules; counts match planted A and B. Next: N2b. |
| 2026-12-18 | N2b | pushed direct | classifyPatient and tally in cascade-match.js: six classes, exclusion reasons, age and sex filters; counts equal planted A and B. Next: N2c. |
| 2026-12-18 | N2c | pushed direct | cascade-intervals.js: gap days, median and quartiles; month or year dates counted as not measurable, never guessed. Next: N2d. |
| 2026-12-18 | N2d | pushed direct | cascade-test.js: batch run over eventsSql; counts, reasons and lag (315 and 235 days) equal planted A and B, also on PostgreSQL 16. Next: N3. |
| 2026-12-18 | N3 | pushed direct | cascade-strength.js: exposed vs unexposed 2x2 (OR, CI, Fisher), left-out counts, counts under 5 masked, alternative orders; equals planted A and B. Next: N4. |
| 2026-12-18 | N4 | pushed direct | POST /api/cascade/test: patterns:run, audit cascade.test (hash and counts), read-only, counts under 5 masked, no patient ids. Next: N5 (M, split first). |
| 2026-12-18 | N5a | pushed direct | Test Your Cascade tab: batch, cohort and 2 to 4 step builder; no run yet. Next: N5b. |
| 2026-12-18 | N5 | pushed direct | Split N5 into N5a to N5d (tab shell and step builder, window and wording, run and counts, intervals and strength and quality); tracker only, no code. Next: N5a. |
| 2026-12-18 | N5b | pushed direct | Window, gap, age and sex inputs; client check as cascade-def.js; plain wording. Next: N5c. |
| 2026-12-18 | N5c | pushed direct | Run button, eligible, reasons and class counts with denominators. Age filter excludes all: no index date. Next: N5d. |
| 2026-12-18 | N5d | pushed direct | Time between steps, strength, other orders, data quality on the tab. Age filter still excludes all. Next: N6. |
| 2026-12-18 | N6 | pushed direct | Split N6 into N6a (examples endpoint, admin only) and N6b (tab section); tracker only, no code. Next: N6a. |
| 2026-12-18 | N6a | pushed direct | POST /api/cascade/examples: admin only, 5 per group, step dates, no patient ids; audit counts only. Next: N6b. |
| 2026-12-18 | N8 | pushed direct | cascade-state.js: six answer states with a reason, returned by /api/cascade/test; not on the tab yet. Next: N12. |
| 2026-12-18 | N6b | pushed direct | Example patients on the tab: three groups, cleared on change, plain 403 message. Next: N8. |
| 2026-12-18 | N12 | pushed direct | cascade-strata.js: crude beside age, sex, encounter and follow-up strata; disagreement flag; reverse order; in /api/cascade/test. Next: D1 (N7 needs D2). |
| 2026-12-18 | D1 | pushed direct | registry-schema.js: pa_pattern, pa_pattern_version, pa_evidence, PAT- ids, append-only triggers; real PostgreSQL test passes. Next: D2 (size M, split first). |
| 2026-12-18 | D2 | pushed direct | Split D2 (M) into D2a to D2c, each S (tracker only). Next: D2a. |
| 2026-12-18 | D2b | pushed direct | registry.js: changed definition = next version, current_version raised, locked against parallel saves; rollback tested. Next: D2c. |
| 2026-12-18 | D2a | pushed direct | registry.js saveDraft: new pattern, version 1, hash and first evidence in one transaction; PostgreSQL tests incl. rollback pass. Next: D2b. |
| 2026-12-18 | D2c | pushed direct | registry.js: same definition on an existing pattern adds one evidence row to that version only; PostgreSQL test. Next: D3. |
| 2026-12-18 | N7 | pushed direct | POST /api/cascade/save: server reruns the test, saves a pre-specified Draft (new, new version or evidence only); permission, audit, PostgreSQL test. Next: D3. |
| 2026-12-18 | D3 | pushed direct | registry.js: lifecycle() with table-driven test of all six states, listPatterns (filters, paging), getPattern; PostgreSQL tests pass. Next: N9. |
| 2026-12-18 | N9 | pushed direct | cascade-report.js: HTML report of a tested question (definition, dataset version, denominators, state, strata, missingness, limits); 5 tests pass. Route split to N9b. |
| 2026-12-18 | PF, PJ | pushed direct | Tracker only: phases PF (9 rows, speed) and PJ (11 rows, jobs and progress), rule 10 for all heavy work, two-letter phase codes in tracker.js. Next: PF1. |
| 2026-12-18 | PF1 | pushed direct | perf.js: step timings in Server-Timing and one log line (names and ms only); elements routes timed; 3 tests pass, PostgreSQL test skipped (no database). Next: PF2. |
| 2026-12-18 | PF2 | pushed direct | cce-flags.js: slim lab query (matching component picked in SQL); PostgreSQL test: same flags as old query, unused fields not sent, under a third of the bytes. Next: PF3. |
| 2026-12-18 | PF3 | pushed direct | Elements in parts: parts=dictionary, /labs, /missingness (audited, permissioned); default still whole until PF4; PostgreSQL test: parts add up to whole. Next: PF4. |
| 2026-12-18 | PF4 | pushed direct | Elements tab shows the dictionary first; lab flags and missingness fill in with own notes and errors; fake-DOM tests (also fail if dictionary waits for labs). Next: PF5. |
| 2026-12-18 | PF5 | pushed direct | Tracker only: PF5 was bigger than one chunk (4 test files, shared cache, two tabs). Split into PF5a (cache and Elements tab), PF5b (cascade tab), PF5c (parts required). Next: PF5a. |
| 2026-12-18 | PF5a | pushed direct | index.html: shared ElementData cache (5 min, fresh batch list, cleared after import, failures not cached, read-only JSON); Elements tab uses it; Reload button; 11 tests pass. Next: PF5b. |
| 2026-12-18 | PF5b | pushed direct | Test Cascade tab: codes from ElementData.dictionary, quality rows from ElementData.missingness, no whole answer; cascade-ui test stub serves parts; 23 tests pass. Next: PF5c. |
| 2026-12-18 | PF5c | pushed direct | /api/elements needs parts=dictionary (400 BAD_PARTS), whole answer gone; tests fixed, 53 pass; 2 PostgreSQL tests skipped (no database). Also fixed stale route list. Next: PF6. |
| 2026-12-18 | PF6 | pushed direct | batch-summary.js + table batch_summary: put (owner), get/fresh/isStale (read-only), records refused, grant in db-readonly.sql; PostgreSQL tests pass. Next: PF7. |
| 2026-12-18 | PF7 | pushed direct | batch-summary.js refresh(): dictionary and missingness stored per dataset hash, reused when current, recalculated when data changes; equal to live queries on PostgreSQL. Next: PF8. |
| 2026-12-18 | PF8 | pushed direct | batch-summary.js: lab flags stored per dataset hash; PostgreSQL test: same as labFlags and the labs route, recalculated after a change; no patient ids. Next: PF9. |
| 2026-12-18 | PF9 | pushed direct | Elements routes serve from the stored summary only when its hash is current, else live; reply has cached and computed_at; unreadable summary falls back. PostgreSQL test pass. PF done. |
| 2026-12-18 | PJ1 | pushed direct | jobs.js: in-memory registry: n of N with declared steps (no free text), masked partials, cancel, TTL, stall, owner only, caps, lost after restart; 7 tests pass. Next: PJ2. |
| 2026-12-18 | PJ2 | pushed direct | chunked.js: patient-bucket chunks with yield, progress, stop and merged counts; JS and SQL bucket split; equals unchunked incl. distinct patients; 8 tests pass incl. PostgreSQL. Next: PJ3. |
| 2026-12-18 | PJ3 | pushed direct | jobs-routes.js: GET /api/jobs/:id and POST cancel, owner only (404 for others), audited job.view/job.cancel with counts only; 6 tests pass. Next: PJ4. |
| 2026-12-18 | PERF1 | pushed direct | Fix: date regex ran ~30x per row in cce view (OFFSET 0) and JIT off per connection. 2000 patients: over 25 s to 0.6 s; 10000: 3 s. Tests added. Next: PJ4. |
| 2026-12-18 | PERF2 | pushed direct | Start re-creates every cce_<batch> view from the current definition, so a redeploy alone applies PERF1 to stored batches; old view 25 s+ to 0.9 s on 2000 patients; 3 tests. Next: PJ4. |
| 2026-12-18 | PP | pushed direct | Tracker only: new phase PP (populations: list, details, delete) as rows PP0 to PP8; PD-35 proposed; PP0 is the owner's. Next: PP1. |
| 2026-12-18 | PP1 | pushed direct | populations-routes.js: GET /api/populations (batches, groups of 2+), counts under 5 as "<5", summary fresh/stale/none, audited; 9 tests + PostgreSQL pass. Next: PP2. |
| 2026-12-18 | PP2 | pushed direct | GET /api/populations/:key: masked counts per code system, time kinds, stored hash; used_by says not recorded (C11). Fixed COLLATE bug found on PostgreSQL. Next: PP3. |
| 2026-12-18 | PP3 | pushed direct | index.html: Populations tab with list and detail panel (masked counts, text only); import clears the element cache and details; 6 UI tests pass. Next: PJ4 (PP4 to PP8 wait for PP0). |
| 2026-12-18 | PP0 | pushed direct | Owner accepted PD-35 (delete keeps patterns, evidence, tombstone). DECISIONS.md updated; PP4 to PP8 unblocked. Next: PP4. |
| 2026-12-18 | PP4 | pushed direct | population-delete.js: plan() dry run (masked counts, runs not recorded) + append-only population_deleted tombstone; 4 tests incl. PostgreSQL pass. Next: PP5. |
| 2026-12-18 | PP6 | pushed direct | Delete-plan and DELETE routes, data:delete (admin only), audit population.delete counts only; bad confirm is 400 before SQL. Real busy check still due. Next: PP7. |
| 2026-12-18 | PP5 | pushed direct | population-delete.js: remove() in one transaction (drop views, tables, summaries, tombstone); refuses emr, unknown, running job. PG test not run here. Next: PP6. |
| 2026-12-18 | PP7 | pushed direct | index.html: Delete on the Populations detail: plan, typed name, DELETE, element cache cleared, list reloaded; 11 UI tests pass. Next: PP8. |
| 2026-12-18 | PP8 | pushed direct | test/population-safety.test.js: roles, read-only, bad names, patterns and evidence untouched, tombstone append-only; remove() checks key first. PP done. Next: PJ4. |
| 2026-12-18 | PJ4 | pushed direct | index.html: watchJob(id, onDone, opts) widget: bar, step n of N, cancel, failed/cancelled/lost/missing/unreachable; 8 UI tests pass. Next: PJ5. |
| 2026-12-18 | PJ5 | pushed direct | cce-events.js eventsQuery + cascade-test.js testBatchChunked: one patient bucket at a time, same masked answer as testBatch; PG part not run here. Next: PJ6. |
| 2026-12-18 | PJ6 | pushed direct | /api/cascade/test/start: 202 + job id, bucket reads with progress/cancel, result via /api/jobs/:id; audit+perm rules; populations busy() real. Strata still need all events. Next: PJ7. |
| 2026-12-18 | PJ7 | pushed direct | Test Cascade tab runs as a job: watchJob progress + Cancel, result on done, field change cancels it. 8 new UI tests pass; synced terminology-status route list (PP3 left it failing). Next: PJ8. |
| 2026-12-18 | PJ8 | pushed direct | Import reply carries summary_job; summaries refresh as a job after COMMIT (step per kind, cancel, batch busy). View stays in the import transaction (B11). 6 tests pass. Next: PJ9. |
| 2026-12-18 | PJ9 | pushed direct | Import screen: step lines (read, upload, store+view, summaries), last summary job followed with watchJob, older part jobs cancelled. 5 new UI tests pass. PJ phase next: PJ10. |
| 2026-12-18 | PJ10 | pushed direct | db.js: read-only pool statement timeout + size from env (safe defaults, bad values warned), dbErrorInfo plain text; owner pool untouched. Routes not wired to it yet. Next: PJ11. |
| 2026-12-18 | PJ11 | pushed direct | test/heavy-work.test.js: no route file calls loadBatch/testBatch/buildReport outside a job; legacy list shrinks only (cascade-routes, PJ12 added). PD-36 accepted. Next: PJ12. |
| 2026-12-18 | IS (plan) | pushed direct | Tracker-only: CS8 Interestingness Score, PD-36 (proposed), phase IS (IS1 to IS7, locked). Missing evidence = Not yet assessed, never 0. Next: PJ11. |
| 2026-12-18 | PJ12 (split) | pushed direct | Tracker-only: PJ12 was M, split into PJ12a to PJ12e (drop sync test route, examples as job + UI, save as job + UI); allowlist now names PJ12d. Next: PJ12a. |
| 2026-12-18 | N13, N14 (plan) | pushed direct | Tracker-only: unit suggestions on Test Cascade: N13 units per lab code in the lab_flags summary, N14 Unit box suggestions. After PJ12e. Next: PJ12a. |
| 2026-12-18 | PJ12a | pushed direct | Sync /api/cascade/test removed; permission and audit rules for /test/start only; tests read the answer via the job (injected user: AUTH_DISABLED sets none). 46 tests pass. Next: PJ12b. |
| 2026-12-18 | PJ12b | pushed direct | POST /api/cascade/examples/start: examples as a bucketed job (admin only, audit counts-free). Sync /examples kept until PJ12c; PJ12c now removes it, PJ12d needs PJ12c. Next: PJ12c. |
| 2026-12-18 | N13, N14 | pushed direct | Units per numeric code in labs answer and lab_flags summary (counts, <5 hidden); Test Cascade Unit box suggests them, notes mixed units. 8 new tests pass. Old stored summaries lack units. Next: PJ12b. |
| 2026-12-18 | PJ12c | pushed direct | Examples button runs watchJob on /examples/start (progress, Cancel, dropped on field change); sync /api/cascade/examples and its rules removed; tests moved to the job. Next: PJ12d. |
| 2026-12-18 | PJ12d | pushed direct | POST /api/cascade/save/start: job reruns the test, then saveDraft (owner pool, session user). Sync save and route() removed; allowlist empty. Audit has no pattern id now. Next: PJ12e. |
| 2026-12-18 | PJ12e | pushed direct | Save as Draft button + optional title on Test Cascade; runs watchJob on /save/start, shows saved id, off after a save. 5 new UI tests pass. Phase PJ done. Next: N9b (as a job). |
| 2026-12-18 | N9b | pushed direct | POST /api/cascade/report/start: report HTML as a job (patients:run, audit cascade.report.start), counts only. Next: N10. |
| 2026-12-18 | fix | pushed direct | cascade-strata.js: a stratum with an empty 2x2 table has no odds ratio; direction() returned a TypeError (found by the error log). Now not assessable. Test added. |
| 2026-12-18 | N11, unlock all | pushed direct | flagship-e2e.test.js: A and B answer, strata, report, rerun compare; PostgreSQL passes. All phases unlocked. Next: F1. |
| 2026-12-18 | N10 | pushed direct | POST /api/cascade/rerun/start: saved definition on a second batch as a job; both results kept; direction and size compared. Next: none eligible (N11 needs C15). |
| 2026-12-18 | F1 | pushed direct | human-review.js: pa_review_human append-only, pinned to version and run; verify needs tick; second-reviewer rule; humanReviews loader. 8 tests, PG ok. Next: F2. |
| 2026-12-18 | F2 | pushed direct | human-review-routes.js: POST /api/patterns/:id/human-review, reviewer from sign-in, errors 400/403/404/409, audit ids only. 5 tests. Next: F3 (M, split first). |
| 2026-12-18 | F3 split | pushed direct | Tracker only: F3 (M) split into F3a form shell, F3b evidence summary, F3c AI panel (all S); F4 now needs F3c. Next: F3a. |
| 2026-12-19 | F3b | zip (push blocked) | Review form: evidence summary (ids, run time, counts, limitations, empty state) from a pattern object; pins the ids, never the decision. 7 tests. Next: F3c. |
| 2026-12-19 | F3a | zip (push blocked) | Review tab: human review form (ids, decision, limitations tick, note) posts to the F2 route; result and error lines; textContent only. 8 tests. Next: F3b. |
| 2026-12-19 | F3c | zip (push blocked) | Review tab: AI assessment panel, labelled advisory, apart from the form; stored review, no-review and error states; never fills the decision. 6 tests. Next: F4. |
| 2026-12-19 | F4 | zip (push blocked) | Review tab: timeline of human and AI reviews, newest first, no edit controls; PD-8 not-a-regulatory-approval line. D6 calls ReviewTimeline.show. 7 tests. Next: F5. |
| 2026-12-19 | F5 | zip (push blocked) | status-vocabulary.test.js: Human Verified only in registry.js and the PD-8 note; needs reviewer, real time, version, run id. registry whole() tightened. 6 tests. Phase F done. Next: E1. |
| 2026-12-19 | E1 | zip (push blocked) | ai-review-schema.js: aggregate-only input builder, reply checker (shape, codes in input, causal and citation flags), schema, instructions. Selftest, 7 tests. Next: E2 (M, split first). |
| 2026-12-19 | E2 split | zip (push blocked) | Tracker only: E2 (M) split into E2a table, E2b gate, E2c preview route, E2d result route (all S). Next: E2a. |
| 2026-12-19 | E2a | pushed direct | ai-review.js: append-only pa_review_ai pinned to current version and latest run; ok or error rows; loader. Selftest, 5 tests (PG skipped). Next: E2b. |
| 2026-12-19 | E2c | pushed direct | ai-review-routes.js: POST ai-preview; switch and PDISC-1 checks, E1 request from latest run, hash stored per session, ids-only audit. 7 tests. Next: E2d. |
| 2026-12-19 | E2b | pushed direct | ai-review-gate.js: switch (default off), PDISC-1 acceptance per session, single-use preview hash bound to session, pattern, version, run. 7 tests. Next: E2c. |
| 2026-12-19 | E2d | pushed direct | POST ai-result: needs this session's preview hash; checkOutput; ok or error row appended; flags returned; ids-only audit. 5 tests. Next: E3 (M, split first). |
| 2026-12-19 | E3 split | pushed direct | Tracker only: E3 (M) split into E3a settings, E3b disclaimer, E3c preview, E3d wire helper, E3e send, E3f result card (all S). Next: E3a. |
| 2026-12-19 | E3b | pushed direct | Review tab: PDISC-1 disclaimer and acceptance tick; AiConsent.value; page text tested equal to server text; no storage. 4 tests, 40 UI tests pass. Next: E3c. |
| 2026-12-19 | E3a | pushed direct | Review tab: AI settings (endpoint, model, key) in page memory only; AiSettings.get; https or localhost; no storage. 4 tests, 36 UI tests pass. Next: E3b. |
| 2026-12-19 | E3c | pushed direct | Review tab: Preview button posts to ai-preview, shows exact request, hash and run read-only; AiPreview.last(). 5 tests, 46 UI tests pass. Next: E3d. |
| 2026-12-19 | E3d | pushed direct | AiWire in page: build model request from previewed instructions and input only (key in header), extract reply text with plain failures. Pure. 6 tests, 52 UI pass. Next: E3e. |
| 2026-12-19 | E3e | pushed direct | Review tab: Send calls the model from the browser with the previewed request, posts hash, model and reply to ai-result; cancel, failure states. 9 tests. Next: E3f. |
| 2026-12-19 | E4 | pushed direct | Stale rule: loader marks AI reviews stale in SQL (version or latest run changed, not stored); lifecycle ignores stale and error rows. 5 tests. Phase E done. |
| 2026-12-19 | E3f | pushed direct | Result card after send: ok or error row, plausibility, flags, errors, advisory; refreshes AI panel and timeline (this review only: no read route yet). 4 tests. Next: E4. |
| 2026-12-19 | C3 split | pushed direct | Tracker only: C3 (M) split into C3a candidates, C3b 2x2 count SQL, C3c small-cell rule (all S). Next: C3a. Also removed the stale live F5 row (already archived DONE). |
| 2026-12-19 | C3a | pushed direct | miner-assoc.js candidates(): pairs by scope, min_exposed pre-filter, ordered and capped, pure. Selftest, 8 tests. Next: C3b. |
| 2026-12-19 | C3b | pushed direct | Pair count SQL: parameterised SELECT, patients not events, five counts only. Fake-pool tests pass; PG test written but skipped (no SMOKE_DATABASE_URL). Next: C3c. |
| 2026-12-19 | C4 split | pushed direct | Tracker only: C4 (L) split into C4a per-pair stats, C4b FDR over the run, C4c status, C4d planted test (all S). Next: C4a. |
| 2026-12-19 | C3c | pushed direct | applyCellRule: small-cell rule (PD-10) on pair counts; insufficient_data, masked table, no total when a cell is hidden, min cell never under 5. 6 tests. Next: C4 (L, split). |
| 2026-12-19 | C4a | pushed direct | assocStats: crude measures, OR and CI, Fisher p (cell under 10) else normal log-OR p; refuses pairs not ready. Hand-checked tests. Next: C4b. |
| 2026-12-19 | C4b | pushed direct | adjustRun: test count and BH q over tested pairs only; untested listed with reasons, q null; inconsistent input refused. 5 tests. Next: C4c. |
| 2026-12-19 | C4c | pushed direct | assignStatus: supported, weak, unsupported, insufficient_data from run parameters only (q_max, lift_min, lift_max); association wording only. 8 tests. Next: C4d. |
| 2026-12-19 | C4d | pushed direct | Planted-fixture test of the miner. Planted DM2/HbA1c has cells of 4, under min cell 5: insufficient_data. No-effect pair unsupported. 11 tests. Next: C5 (M, split first). |
| 2026-12-19 | C5 split | pushed direct | Tracker only: C5 (M) split into C5a order classifier, C5b count SQL, C5c small-cell rule on ordered counts (all S). Next: C5a. |
| 2026-12-19 | C5a | pushed direct | miner-seq.js classifyOrder (day precision, inclusive window, kinds never merged, coarse and missing times counted) and tallyOrder. Selftest, 11 tests. Next: C5b. |
| 2026-12-19 | C5c | pushed direct | applyOrderCellRule: insufficient_data on small key cell or few usable; classes under 5 masked, totals hidden; unusable share. 9 tests. C5 done. Next: C6. |
| 2026-12-19 | C5b | pushed direct | Sequence count SQL: parameterised, patients not events, nine counts only. Fake-pool tests pass; PG test ran on PostgreSQL 16 and agrees with classifyOrder. Next: C5c. |
| 2026-12-19 | C6 | pushed direct | seqStats: direction share, ratio, exact sign test, same-day ties left out. seqStatus from q_max and direction_min. Planted order tests, 10 new tests. Next: C7 (M, split). |
| 2026-12-19 | C7 split | pushed direct | Tracker only: C7 (M) split into C7a patient windows, C7b change summary, C7c aggregate SQL, C7d small-cell rule (all S). Next: C7a. |
| 2026-12-19 | C7a | pushed direct | miner-temporal.js patientWindows: pre/at_anchor/post/outside, every value counted, units never converted, cross-kind only if run lists the pair. Selftest, 13 tests. Next: C7b. |
| 2026-12-19 | C7b | pushed direct | changeSummary: pairs, median, quartiles, up/down/unchanged, exact sign test (ties out); only-pre/only-post/neither counted. Selftest, 8 tests. Next: C7c. |
| 2026-12-19 | C7c | pushed direct | temporalQuery: one SELECT, aggregates only; temporalSummaryOf, temporal. Fake-pool tests; PG test equals patientWindows+changeSummary (PG16). Next: C7d. |
| 2026-12-19 | C8 | pushed direct | eventWindows, eventRates (70% usable-time rule, patient-level sign test), rateStatus. 8 tests. Added C8b (SQL) and C8c (cell rule) as C8 children. Next: C8b. |
| 2026-12-19 | C7d | pushed direct | applyTemporalCellRule: insufficient_data under min pairs (min 5); counts under 5 masked, totals and statistics hidden with them. 6 tests. C7 done. Next: C8. |
| 2026-12-19 | C8b | pushed direct | rateQuery: one SELECT, aggregates only; rateSummaryOf (shared rateStats), rates. Fake-pool tests; PG test equals eventWindows+eventRates (PG16). Next: C8c. |
| 2026-12-19 | C8c | pushed direct | applyRateCellRule: insufficient_data (unusable dates, too few usable); counts under 5 masked, totals and statistics hidden. 7 tests. Next: C9 (M, split). |
| 2026-12-19 | C9 split | pushed direct | Tracker only: C9 (M) split into C9a expected and residual, C9b ranking, C9c rare combinations, C9d small-cell rule, C9e planted test (all S). Next: C9a. |
| 2026-12-19 | C9a | pushed direct | miner-anomaly.js pairExpected: expected from marginals, Pearson residual, direction, low_expected. Selftest, 6 hand-checked tests. Next: C9b. |
| 2026-12-19 | C9b | pushed direct | rankUnexpected: Fisher p, BH q over all tested pairs, residual and q cuts, low_expected listed last, cap with truncated flag. Selftest, 5 tests. Next: C9c. |
| 2026-12-19 | C9c | pushed direct | rareCombinations: raw 2x2 counts, common elements seen together far less than expected, never_together, ranked by expected minus observed, cap. Selftest, 5 tests. Next: C9d. |
| 2026-12-19 | C9d | pushed direct | applyAnomalyCellRule: cells under 5 show <5, totals, expected, residual, p, q, never_together hidden with them; item stays listed; owner mask false. 5 tests. Next: C9e. |
| 2026-12-19 | C10 | pushed direct | patientOutliers: value and interval outliers on median/MAD; no_spread and min_n guards; masked view counts only, owner detail. 8 tests. Next: C11 (M, split). |
| 2026-12-19 | C9e | pushed direct | Planted test: DM2/HbA1c has cells of 4 so PD-10 keeps it untested (residual 6/sqrt10 hand-checked); control not listed; 3 never-together; cap; masking. 7 tests. C9 done. Next: C10. |
| 2026-12-19 | C11 split | pushed direct | Tracker only: C11 (M) split into C11a schema, b params, c run record, d association, e sequence, f temporal and rates, g anomaly, h job (all S). Next: C11a. |
| 2026-12-19 | C11a | pushed direct | run-schema.js: pa_run (insert, one finishing update, no delete), pa_evidence.run_id FK, step in server.js. Selftest, 3 tests; PostgreSQL 16 part run and passed. Next: C11b. |
| 2026-12-19 | C11b | pushed direct | run.js: DEMO_PARAMS for 7 kinds, readRunParams (typos, ranges, min cell 5 refused, demo_values, changed); every miner accepts the result. Selftest, 7 tests. Next: C11c. |
| 2026-12-19 | C11c | pushed direct | run.js startRun (dataset version per batch, heavy, for the job), finishRun (once), getRun. Fake-pool tests; PostgreSQL 16 test passed. Next: C11d. |
| 2026-12-19 | C11e | pushed direct | run.js runSequence(source, params): order counts, cell rule, seqStats, BH q, seqStatus; masked hides share, ratio, p, q. Selftest, 5 planted tests. Next: C11f. |
| 2026-12-19 | C11d | pushed direct | run.js runAssociation(source, params): candidates, injected counts, cell rule, stats, BH q, status; masked, cancel, progress. Selftest, 6 planted tests. Next: C11e. |
| 2026-12-19 | C11g | pushed direct | run.js runAnomaly: unexpected (BH over tested), rare, outlier leads from one count pass; masked; always needs_investigation. Selftest, 6 planted tests. Next: C11h. |
| 2026-12-19 | C11f | pushed direct | run.js runTemporal, runRates (targets in opts): cell rules, BH q, rateStatus; masked hides totals, rates, p, q. Selftest, 6 planted tests. Next: C11g. |
| 2026-12-19 | C11h | pushed direct | run.js runDiscovery job: start record, chunk per kind group, progress n of N, cancel, finishRun once with summed n_tests, masked result. Selftest, 7 tests. C11 done. Next: C12. |
| 2026-12-19 | C12 split | pushed direct | Tracker only: C12 (M) split into C12a source for pair kinds, C12b outlier items, C12c POST /api/discover, C12d GET /api/runs (all S). Next: C12a. |
| 2026-12-19 | C12a | pushed direct | run-source.js makeRunSource(db, batch): dictionary, pairCounts, seqCounts, temporal, rates; SELECT only, counts only. Selftest, 6 fake-pool tests; PostgreSQL part written, not run. Next: C12b. |
| 2026-12-19 | C12b | pushed direct | run-source.js outlierItems: value, interval, 8 buckets, ids stay in the job. Fake-pool tests incl. no-id; PostgreSQL not run. Next: C12c. |
| 2026-12-19 | C12c | pushed direct | discover-routes.js POST /api/discover: params, targets, scope checked; busy map; job not awaited; 202 job_id, 429. In server.js. 6 fake-pool tests. Next: C12d. |
| 2026-12-19 | C13 | pushed direct | Discover tab part 1: batch, kinds, scope, parameters, demo-value banner, targets, run, progress; result kept for C14. 8 UI tests. Next: C14 (M, split first). |
| 2026-12-19 | C12d | pushed direct | GET /api/runs, /api/runs/:id (stored record, no results); run.js listRuns; audit run.list, run.view. 4 tests, 2 old tests updated. C12 done. Next: C13. |
| 2026-12-19 | C14 split | pushed direct | Tracker only: C14 (M) split into C14a list, b evidence card, c drill.js sampleRefs, d POST /api/discover/records, e drill-down UI (all S). Next: D4. |
| 2026-12-19 | D4 | pushed direct | patterns-routes.js: POST/GET /api/patterns, GET /api/patterns/:id; audit pattern.list, pattern.view; no client sample_refs. Selftest, 8 fake-pool tests. Next: D6 (M, split first). |
| 2026-12-19 | D6 split | pushed direct | Tracker only: D6 (M) split into D6a ai and human status in list, b table, c status chips, d filters (all S). Next: D6a. |
| 2026-12-19 | C14a | pushed direct | Discover tab: candidates per kind group, best q first, top 50 + show all, masked counts never 0. 2 UI tests. PD-23, 25, 31-34 accepted. Next: D6b (then C14b). |
| 2026-12-19 | D6a | pushed direct | registry.js statuses(): ai_status (none, reviewed, stale, error) and human_status (none or the decision, current flag) in list and get, apart from the label. 4 tests. Next: D6b. |
| 2026-12-19 | D6b | pushed direct | Registry tab table: GET /api/patterns, id, title, kind, version, label; loading, empty, error states; newest answer wins. 4 UI tests. Next: D6c. |
| 2026-12-19 | D6c | pushed direct | Registry table: three separate chips per row (statistical, AI, human), older-run note, unknown never shown as a pass. 2 UI tests. Next: D6d. |
| 2026-12-19 | D6d | pushed direct | Registry filters (title, kind, label), paging; labels sent by GET /api/patterns so the page writes no status word. 2 UI tests. D6 done. Next: D7 (M, split first). |
| 2026-12-19 | C14b | pushed direct | Discover evidence card: counts (2x2 or per kind), effect numbers, status, reasons, run id, demo flag; masked stays masked, no cause wording. 3 UI tests. Next: D7 (M, split first). |
| 2026-12-19 | D7 split | pushed direct | Tracker only: D7 (M) split into D7a pattern page shell, b definition and versions, c evidence runs (all S). Next: D7a. |
| 2026-12-19 | D7c | pushed direct | Pattern page evidence runs: one entry per run, newest first, numbers as saved (hidden stays hidden, "<5" kept), no record ids. 3 UI tests. D7 done. Next: D8. |
| 2026-12-19 | D8 | pushed direct | Provenance block: dataset and version, algorithm and parameters, first and last discovery, supporting stats; run record joined into GET pattern. 2 UI tests. Next: D9. |
| 2026-12-19 | D9 | pushed direct | Registry export: GET /api/patterns/export.json and .csv, same filters, all rows, list fields only, formula-safe CSV, audit pattern.export. 4 tests. Phase D done. Next: G1 (M, split first). |
| 2026-12-19 | G1a | pushed direct | revalidate.js classify(previous, next, opts): five classes, reasons, from/to delta; hidden number never compared; direction flip is unsupported. 7 tests. Next: G1b. |
| 2026-12-19 | G1 split | tracker only | G1 (M) split into G1a classify, G1b recompute association and sequence, G1c recompute anomaly and temporal, G1d revalidateVersion (all S). Next: G1a. |
| 2026-12-19 | G1b | pushed direct | revalidate.js recompute for association and two-step sequence: evidence shape, masked table, no raw cells, q from one test; scope, value rules, windows refused. 5 tests. Next: G1c. |
| 2026-12-19 | G1c | pushed direct | revalidate.js recompute for anomaly pair and temporal: needs_investigation, not_listed or insufficient_data, masked, no raw cells. classify does not judge these words yet (owner to decide). 4 tests. Next: G1d. |
| 2026-12-19 | D5 split | pushed direct | Tracker only: D5 (M) split into D5a registry accepts pair kinds, b draftOf builder, c Save as Draft, d save all that pass (all S). Next: D5a. |
| 2026-12-19 | G2 | pushed direct | pa_revalidation (append-only) and POST /api/revalidate job: new evidence and comparison per version, skips listed, only pa_run/evidence/revalidation written. 6 tests, PostgreSQL smoke ok. Next: G3. |
| 2026-12-19 | G1d | pushed direct | revalidateVersion: recompute on the new batch, then classify; returns evidence, classification, reasons, delta; writes nothing; mask stays on. 6 tests. G1 done. Next: G2. |
| 2026-12-19 | G3 | pushed direct | Revalidation Required rule: a comparison keeps Human Verified only in an unbroken chain back to the verified run; live loader reads pa_revalidation. 2 tests, PostgreSQL checked. Next: G4. |
| 2026-12-19 | G4 | pushed direct | Revalidate tab: pick batch and patterns, job with progress, comparison of earlier and new run as saved, skipped list, Re-decide link to Review. 8 UI tests. Phase G done. Next: O1. |
| 2026-12-19 | O1 | pushed direct | O1 (windows, six follow-up outcomes, masked outcomeTable in miner-seq.js; SQL counts split to O1b). Also: Discover shows pairs n of N inside a group (was stuck at 1 of 3). 5 tests. Next: O1b. |
| 2026-12-19 | O2 | pushed direct | Tracker only: O2 split into O2a (episode steps per patient), O2b (frequent elements), O2c (rows per bucket), O2d (buildSequences, chunked). Next: O2a. |
| 2026-12-19 | O1b | pushed direct | O1b: SQL counts of the six outcomes of one pair (miner-seq.js), 6 tests, checked on PostgreSQL against followOutcome in 6 windows. Next: O2 (M, split first). |
| 2026-12-19 | O2a | pushed direct | O2a: miner-cascade.js episodeSequence (episodes into ordered steps, same-time set, undated and coarse counted), 9 tests. Next: O2b. |
| 2026-12-19 | O2b | pushed direct | O2b: miner-cascade.js distinct patients per element per bucket (SQL) and keepFrequent (min cell 5, support, eligibility), 6 tests, PG-checked over 4 buckets. Next: O2c. |
| 2026-12-19 | O2c | pushed direct | O2c: miner-cascade.js sequenceRowsQuery (kept elements, one bucket) and rowsByPatient (ids dropped), 6 tests, PG-checked over 4 buckets. Next: O2d. |
| 2026-12-19 | O2d | pushed direct | O2d: miner-cascade.js buildSequences (chunked two passes, progress, cancel, no patient ids), 6 tests, PG-checked 1 vs 4 buckets. O2 done. Next: O3 (M, split first). |
| 2026-12-19 | O3 | pushed direct | Tracker only: O3 split into O3a (holds, reference matcher), O3b (prefixSpan, order), O3c (gap rules), O3d (cascadeTree, planted test). Next: O3a. |
| 2026-12-19 | O3a | pushed direct | O3a: miner-cascade.js holds and endPositions, the reference matcher (order, min and max gap, every end position tracked), 5 tests. Next: O3b. |
| 2026-12-19 | O3b | pushed direct | O3b: miner-cascade.js prefixSpan (distinct patients, min 5, max_length, pruning, repeats), 8 tests incl. exhaustive check against holds. Next: O3c. |
| 2026-12-19 | O3c | pushed direct | O3c: miner-cascade.js prefixSpan min_gap_days and max_gap_days (every end position kept), equals holds patient by patient, 8 tests. Next: O3d. |
| 2026-12-19 | O3d | pushed direct | O3d: miner-cascade.js cascadeTree (parent links, branching, maximal cascades, max_patterns and truncated, masked counts), planted test, 6 tests. O3 done. Next: O4. |
| 2026-12-19 | O4 | pushed direct | Tracker only: O4 split into O4a (cascade params), O4b (mine and count tests), O4c (crude table, FDR), O4d (strata), O4e (runDiscovery wiring). Next: O4a. |
| 2026-12-19 | O4c | pushed direct | O4c: runCascade crude table per tested cascade, BH q over the tested m, status from q_max and OR interval, masked; progress shapes fixed. 14 tests. Next: O4d. |
| 2026-12-19 | O4b | pushed direct | O4b: run.js runCascade (sequences, prefixSpan, cascadeTree, cell rule, test count, masked, cancel), planted test, 9 tests. Next: O4c. |
| 2026-12-19 | O4a | pushed direct | O4a: run.js cascade kind (demo values, optional gaps, refused typos), runDiscovery refuses a kind with no runner, 5 tests; miners read the names. Next: O4b. |
| 2026-12-19 | O4d | pushed direct | O4d: runCascade strata per tested cascade (source.cascadeStrata), disagreeing strata listed, unmasked small counts refused; real age-confounder test, 4 tests. Next: O4e. |
| 2026-12-19 | O4e | pushed direct | O4e: runDiscovery cascade group (progress, cancel, masked result, tests in n_tests), run-source cascade methods, min_gap_days refused, 7 tests. O4 done. Next: O5. |
| 2026-12-19 | O5 | pushed direct | Tracker only: O5 split into O5a (resources filter, modeResources), O5b (cascade mode param), O5c (discover routes), O5d (Discover tab). Next: O5a. |
| 2026-12-19 | O5a | pushed direct | O5a: miner-cascade.js modeResources and resources filter in both queries and buildSequences (one list, n unchanged), 7 tests. Next: O5b. |
| 2026-12-19 | O5b | pushed direct | O5b: run.js cascade mode param (demo mixed, in changed), resources to source.sequences, mode in result and stored params, 7 tests. Next: O5c. |
| 2026-12-19 | O5c | pushed direct | O5c: discover-routes.js cascade kind (mode, no targets, groups refused for cascade-only), records NO_DRILLDOWN for cascade, 7 route tests. Next: O5d. |
| 2026-12-19 | O5d | pushed direct | O5d: Discover tab cascade kind (demo values, mode select, optional gaps, summary line of counts), 4 UI tests, discover-ui tests 2 and 8 green again. Next: O6. |
| 2026-12-19 | O6 | pushed direct | O6: miner-numeric.js (Pearson, Spearman on within-patient changes, units checked, cell rule and mask), 7 tests; SQL and run wiring split to O6b. Next: O6b. |
| 2026-12-19 | O6b | pushed direct | Tracker only: O6b split into O6c (SQL aggregate), O6d (run.js numeric kind), O6e (run-source and runDiscovery group), O6f (routes and Discover tab). Next: O6c. |
| 2026-12-19 | O6b | pushed direct | Tracker only: O6b split into O6b1 (SQL aggregate), O6b2 (run.js numeric kind), O6b3 (run-source and runDiscovery group), O6b4 (routes and Discover tab). Next: O6b1. |
| 2026-12-19 | O6c | pushed direct | O6c: miner-numeric.js numericQuery (aggregates only, ranks and corr in SQL), numericSummaryOf, numeric; 5 tests, SQL run on PostgreSQL 16. Next: O6d. |
| 2026-12-19 | O6d | pushed direct | O6d: run.js numeric kind (settings, units required), runNumeric (cell rule, BH q on Spearman p, status, mask), 6 tests; page demo block added. Next: O6e. |
| 2026-12-19 | O6e | pushed direct | O6e: run-source.js numeric (one checked aggregate SELECT), runDiscovery numeric group (targets.numeric, progress, cancel), 4 tests. Next: O6f. |
| 2026-12-19 | P1 | pushed direct | P1: miner-recur.js patientRecurrence (readings, diagnoses, episodes, repeats apart; once, one_episode, recurring), tallyRecurrence, selftest, 9 tests. Next: P2. |
| 2026-12-19 | O6f | pushed direct | O6f: discover-routes targets.numeric, Discover tab numeric kind (units, pickers, summary line), 3 route and 2 UI tests; source.numeric returns the raw row. Next: P1. |
| 2026-12-19 | P2 | pushed direct | P2: recurrenceSupport (patients and rows side by side, repeaters vs recurring, cell rule, mask), planted recurrence fixture, 4 tests. Next: P3. |
| 2026-12-19 | Q3a | pushed direct | Q3a: miner-patient.js comparableGroup (same sex and age band, optional encounter band, min_reference never under 5, target_unknown, masked size), 6 tests. Next: Q3b. |
| 2026-12-19 | Q3 | pushed direct | Tracker only: Q3 split into Q3a (comparable group), Q3b (trajectory difference), Q3c (patient-scope result and mask). Next: Q3a. |
| 2026-12-19 | Q2 | pushed direct | Q2: miner-patient.js patientRareCombinations and rapidLabChange (patient scope, never a population finding, masked counts), selftest, 6 tests. Next: Q3 (M, split first). |
| 2026-12-19 | Q1 | pushed direct | Q1: miner-unexpected.js stratumOf, stratifiedExpected (within age and sex strata, crude baseline), rankUnexpectedStrata (evidence tier, novelty, explained list, mask), 8 tests. Next: Q2. |
| 2026-12-19 | P3 | pushed direct | P3: miner-recur.js patternRepeats (separate occurrences of an ordered pattern in one patient) and sequenceRepeatSupport (cell rule, mask), planted test, 5 tests. Next: Q1. |
| 2026-12-19 | Q3c | pushed direct | Q3c: miner-patient.js patientTrajectory (comparable group plus trajectory difference, patient scope, masked counts only, owner detail), 5 tests; phase Q done. Next: R1. |
| 2026-12-19 | Q3b | pushed direct | Q3b: miner-patient.js trajectoryDifference (change from first reading at offsets vs reference median and MAD, no_spread, min_points never under 5), 6 tests. Next: Q3c. |
| 2026-12-19 | R2 | pushed direct | Tracker only: R2 split into R2a (graph model), R2b (SVG and text alternative), R2c (click figures), R2d (filters and expand). Next: R2a. |
| 2026-12-19 | R1 | pushed direct | R1: Discover tab Cascades group and evidence card: denominators by outcome, left-out reasons, total only when nothing hidden, batch quality report; 3 UI tests. Next: R2 (M, split first). |
| 2026-12-19 | R2b | pushed direct | R2b: cascade graph SVG (size = patients, width = strength, arrowhead = order, role img) plus one-line-per-edge text list, hidden drawn smallest and said so, 5 tests. Next: R2c. |
| 2026-12-19 | R2a | pushed direct | R2a: pure graphOf in a marked block of the page script (layers by steps, stable order, edge strength child over parent, hidden stays null), vm-tested, 5 tests. Next: R2b. |
| 2026-12-19 | EX-R | pushed direct | Owner ask: Show all patients (examples job all: true, up to 500 per group, totals); Try other examples on Test Your Cascade (random pair, skip last) and Discover (random anchor, lab, event); 9 tests. |
| 2026-12-19 | EL-C | pushed direct | Owner ask, outside the rows: Elements tab Send to Test Your Cascade (2 to 4 ticked codes become the ordered steps, batch passed on, nothing runs by itself), 4 tests. Next: R2c. |
| 2026-12-19 | DC-ID | pushed direct | Owner ask: Discover evidence card Show all case ids (patients with all of the lead's elements, via /api/elements/cases, 500 a page, Load more), says order and window are not applied; 3 tests. |
| 2026-12-19 | R2d | pushed direct | R2d: cascade graph part 4: filters (smallest patients, most steps), run window shown (not a filter), Expand or Collapse, first layer open; list and label follow; 7 UI tests. Next: R3. |
| 2026-12-19 | R3 | pushed direct | Tracker only: R3 (timeline view) split into R3a (pure model), R3b (repeats), R3c (job and route), R3d (UI timeline), R3e (UI occurrences and repeats). Next: R3a. |
| 2026-12-19 | R3a | pushed direct | R3a: cascade-timeline.js (pure, selftest): per step reached, first occurrence, transition share; per transition gap n, median, quartiles; masked (PD-10); 6 tests. Next: R3b. |
