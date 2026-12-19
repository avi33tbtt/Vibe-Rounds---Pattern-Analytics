# VibeRounds Pattern Analytics: Tracker (index)

Prototype. Synthetic or de-identified, approved data only. Not for clinical use. Plan index: `PLAN.md`.

## READ THIS FIRST (rules for Claude; this index stays under about 6 KB)

1. Trigger: the owner says **"do next"**. Do exactly one row, then stop.
2. Read only: this file, then **only the one phase file** holding the next row, then only the plan file `PLAN.md` maps to that row's Ref. Never read other phase files, `docs/archive/`, `index.html` or a copied module whole (use `grep -n` then `sed -n`). `node tools/tracker.js next` prints the next row.
3. **SPLIT RULE.** Every row has a Size: `S`, `M` or `L`.
   - `S` = fits the chunk guard below. Build it.
   - **`M` or `L` (medium or above) is never built directly. It is split first**, in its own tracker-only session: mark the parent `SPLIT`, add child rows (`C3a`, `C3b`, ...) each sized `S`, set the first child as next and stop.
   - Archive the parent row at once (`node tools/tracker.js archive <id>`). A `Needs` id is met when no live row has that id or a child of it.
   - A row bigger than expected is split at once, before any code. Never half-build.
4. **Chunk guard (an `S` row must fit all):** at most about 250 changed lines of source and 120 of test; at most 2 source files plus 1 test file; at most one UI section (about 250 lines of `index.html`) and one new endpoint family; reads at most about 400 lines of other files.
5. **Pick** the first `TODO` row, in PHASES-table order then row order, whose Needs are all `DONE` and whose phase is OPEN. `LOCKED` phases wait for "start phase X". Rows marked (YOU) are the owner's; never mark them `DONE`.
6. **Conventions:** single-file modules, `--selftest` per module, parameterised SQL only, scoped read-only views only, every route audited and permission-checked, no new dependency without the owner's OK, no `localStorage` for patient data, no invented clinical content (PD-8). Never weaken a safeguard (consent gate, read-only role, small-cell rule, audit, append-only history, sharing gates).
7. **Verify lightly:** run only the new or edited tests plus safety tests the row names. Never the whole suite. The LLM is never called in tests. Never claim an unseen pass.
8. **Deliver** one zip `pa-<id>-<date>.zip` of repo-relative new and changed files only, always with the phase, archive and log files and this index (snapshot only). Finished row: `node tools/tracker.js done <id> "what was done"` (moves it to the archive). One new log line, 200 characters max. Summary 2 to 4 sentences, then "Extract at the repo root, commit, push." On "push direct": commit, push, log "pushed direct".
9. Replies short: no recap, no long code echo. One row at a time.
10. **Heavy work** (a row that scans a whole batch, imports, mines, revalidates, compares or calls the LLM; over about 2 s on demo data) never runs inside one request. It runs as a job (`jobs.js`, `chunked.js`): patient-bucket chunks, yield between chunks, progress n of N, cancel, owner-only result, masked partials, `watchJob` bar. Sync only for a cached summary or a few hundred rows. Before PJ1 to PJ4 are DONE, a picked heavy row first gets those Needs (tracker-only session).

Other commands: `status`, `redo <id>`, `skip <id>`, `split <id>`, `start phase <X>`, `unlock all`, `do next x2` (two tiny `S`).

Legend: `TODO` `IN PROGRESS` `DONE` `BLOCKED` `SKIPPED` `SPLIT` `LOCKED`.

## Archiving

- `node tools/tracker.js done <id> "note"` moves a finished row to `docs/archive/tracker/PHASE-<X>.md`, deletes an emptied phase file and trims the log. Then mark an emptied phase `DONE` below.
- Plan file no live row needs: `git mv` to `docs/archive/plan/`, fix `PLAN.md`.
- `npm test` checks size limits (this file and plan files 7 KB, phase files 4 KB, `PLAN.md` 3 KB). Over: split the file.

## SNAPSHOT

- Last delivered: C14a (2026-12-19), pushed direct.
- **Next row: D6b** (C14b follows in phase C) (phase D before C; D5 waits for C14). All phases unlocked on 2026-12-18 ("unlock all"); rows wait only for their Needs.
- A, B, M, PF, PP, PJ, N, F, E done; rest OPEN.
- PD-1 to PD-18 and section 3 answers accepted 2026-12-16.
- PD-23, 25, 31 to 34 accepted 2026-12-19 ("accepted recommended"); PD-35, 36 accepted. Phase IS (CS8) added.

## PHASES (release order, §17; "do next" follows this table)

| Phase | Name | File | Status | Rows | M/L |
|-------|------|------|--------|------|-----|
| A | Foundation | `tracker/PHASE-A-foundation.md` | DONE | 0 | 0 |
| B | Data in, contextual elements | `tracker/PHASE-B-data-in-contextual-elements.md` | DONE | 0 | 0 |
| M | Cascade event foundation | `tracker/PHASE-M-cascade-foundation.md` | DONE | 0 | 0 |
| PF | Speed, elements and summaries | `tracker/PHASE-PF-speed-elements.md` | DONE | 0 | 0 |
| PP | Populations: list, details, delete | `tracker/PHASE-PP-populations.md` | DONE | 0 | 0 |
| PJ | Jobs, chunks, progress | `tracker/PHASE-PJ-jobs-progress.md` | DONE | 0 | 0 |
| N | Test Your Cascade | `tracker/PHASE-N-test-your-cascade.md` | DONE | 0 | 0 |
| D | Pattern Registry | `tracker/PHASE-D-pattern-registry.md` | OPEN | 7 | 1 |
| F | Human review | `tracker/PHASE-F-human-review.md` | DONE | 0 | 0 |
| E | AI review | `tracker/PHASE-E-ai-review.md` | DONE | 0 | 0 |
| C | Pattern Miner | `tracker/PHASE-C-pattern-miner.md` | OPEN | 5 | 0 |
| G | Revalidation | `tracker/PHASE-G-revalidation.md` | OPEN | 4 | 1 |
| O | Cascade discovery | `tracker/PHASE-O-cascade-discovery.md` | OPEN | 6 | 2 |
| P | Recurrence | `tracker/PHASE-P-recurrence.md` | OPEN | 3 | 0 |
| Q | Unexpected and anomalies | `tracker/PHASE-Q-unexpected-anomalies.md` | OPEN | 3 | 1 |
| R | Cascade views and evidence | `tracker/PHASE-R-cascade-views.md` | OPEN | 4 | 2 |
| IS | Interestingness Score (triage rank) | `tracker/PHASE-IS-interestingness.md` | OPEN | 7 | 0 |
| S | Cascade in review, registry and sharing | `tracker/PHASE-S-cascade-knowledge.md` | OPEN | 3 | 0 |
| H | Relationships | `tracker/PHASE-H-relationships.md` | OPEN | 4 | 2 |
| T | Incremental discovery | `tracker/PHASE-T-incremental.md` | OPEN | 2 | 1 |
| I | Research sharing | `tracker/PHASE-I-research-sharing.md` | OPEN | 7 | 2 |
| J | External validation | `tracker/PHASE-J-external-validation.md` | OPEN | 4 | 2 |
| L | Hardening and docs | `tracker/PHASE-L-hardening-and-docs.md` | OPEN | 5 | 3 |
| U | Evidence robustness | `tracker/PHASE-U-evidence-robustness.md` | OPEN | 6 | 4 |
| V | Cohort comparison | `tracker/PHASE-V-cohort-comparison.md` | OPEN | 5 | 3 |
| W | Research workbench | `tracker/PHASE-W-research-workbench.md` | OPEN | 5 | 4 |
| X | Cross-dataset knowledge | `tracker/PHASE-X-cross-dataset.md` | OPEN | 5 | 4 |
| Y | Trajectories and treatments | `tracker/PHASE-Y-trajectories-treatments.md` | OPEN | 5 | 5 |
| Z | Pattern assistant | `tracker/PHASE-Z-pattern-assistant.md` | OPEN | 3 | 3 |
| K | Links to other apps | `tracker/PHASE-K-links-to-other-apps.md` | OPEN | 3 | 2 |
| I-cases | De-identified case sharing | `tracker/PHASE-I-cases-de-identified-case-sharing.md` | OPEN | 4 | 2 |

Total 100 live rows. R1 (flagship, §17): B, M, N, D1 to D3.

## Logs

`tracker/LOG.md` (newest first); older: `docs/archive/LOG.md` (write only).
