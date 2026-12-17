# VibeRounds Pattern Analytics: Tracker (index)

Prototype. Synthetic or de-identified, ethically approved and legally permitted data only. Not for clinical use.
Plan index: `PLAN.md` (open only the file a row's Ref names).
Reference repos (clone only when a row's Notes name a file to copy): cohort app `5536c27`, Case app `52a724f`.

## READ THIS FIRST (rules for Claude; this index stays under about 6 KB)

1. Trigger: the owner says **"do next"**. Do exactly one row, then stop.
2. Read only: this file, then **only the one phase file** holding the next row, then only the plan file `PLAN.md` maps to that row's Ref. Never read other phase files, `docs/archive/`, `index.html` or a copied module whole (use `grep -n` then `sed -n`). `node tools/tracker.js next` prints the next row without loading files.
3. **SPLIT RULE (protects the owner's free Claude limit).** Every row has a Size: `S`, `M` or `L`.
   - `S` = fits the chunk guard below. Build it.
   - **`M` or `L` (medium or above) is never built directly. It is split first**, in its own short session that changes only the tracker: mark the parent `SPLIT`, add child rows (`C3a`, `C3b`, ...) each sized `S`, set the first child as next, deliver the updated phase file and stop. The build happens in the following "do next" sessions.
   - Archive the parent row at once (`node tools/tracker.js archive <id>`). A `Needs` id is met when no live row has that id or a child of it.
   - Any row that turns out bigger than expected while reading is also split at once, before any code is written. Never half-build and never carry on past the guard.
4. **Chunk guard (an `S` row must fit all):** at most about 250 changed lines of source and 120 of test; at most 2 source files plus 1 test file; at most one UI section (about 250 lines of `index.html`) and one new endpoint family; reads at most about 400 lines of other files; no exploring beyond the row; no refactors of finished rows.
5. **Pick** the first `TODO` row, in PHASES-table order then row order, whose Needs are all `DONE` and whose phase is OPEN. `LOCKED` phases wait for "start phase X". Rows marked (YOU) are the owner's; never mark them `DONE`.
6. **Conventions:** single-file modules, `--selftest` per module, parameterised SQL only, scoped read-only views only, every route audited and permission-checked, no new dependency without the owner's OK, no `localStorage` for patient data, no invented clinical content (PD-8). Never weaken a safeguard (consent gate, read-only role, small-cell rule, audit, append-only history, sharing gates). Statistical functions are tested against hand-computed values.
7. **Verify lightly:** run only the new or edited tests plus safety tests the row names. Never the whole suite. The LLM is never called in tests (stub). Never claim a pass that was not seen.
8. **Deliver** one zip `pa-<id>-<date>.zip` of repo-relative new and changed files only, always including the updated phase and archive files, this index (snapshot line only) and `tracker/LOG.md`. Finished row: `node tools/tracker.js done <id> "what was done"` (moves it to the archive). One new log line, 200 characters max. Show `unzip -l`. Summary 2 to 4 sentences, then: "Extract at the repo root, commit, push." If the owner says "push direct", commit and push instead and log "pushed direct".
9. Replies short: no recap of finished work, no long code echo. One row in flight at a time.

Other commands: `status` (snapshot and next row only), `redo <id>`, `skip <id>`, `split <id>`, `start phase <X>`, `unlock all` (opens every phase except I-cases), `done <id>`, `do next x2` (only when both next rows are `S` and tiny: docs, tests or a few lines).

Legend: `TODO` `IN PROGRESS` `DONE` `BLOCKED` `SKIPPED` `SPLIT` `LOCKED`. Size: `S` `M` `L`.

## Archiving

- `node tools/tracker.js done <id> "note"` moves a finished row to `docs/archive/tracker/PHASE-<X>.md`, deletes an emptied phase file and trims the log. Then mark an emptied phase `DONE` below.
- Plan file no live or later row needs: `git mv` to `docs/archive/plan/`, fix the `PLAN.md` table.
- `npm test` checks size limits (this file and plan files 7 KB, phase files 4 KB, `PLAN.md` 3 KB). Over: split the file.

## SNAPSHOT

- Last delivered: B1d (2026-12-17).
- **Next row: B2** (`tracker/PHASE-B-data-in-contextual-elements.md`), size M: split first.
- A done, B open, rest LOCKED.
- PD-1 to PD-18 and section 3 answers accepted 2026-12-16. Phase I-cases needs its own "start phase I-cases".
- PD-23, PD-25 proposed.

## PHASES (recommended order; "do next" follows this table)

| Phase | Name | File | Status | Rows | M/L |
|-------|------|------|--------|------|-----|
| A | Foundation | `tracker/PHASE-A-foundation.md` | DONE | 0 | 0 |
| B | Data in, contextual elements | `tracker/PHASE-B-data-in-contextual-elements.md` | OPEN | 8 | 2 |
| M | Cascade event foundation | `tracker/PHASE-M-cascade-foundation.md` | LOCKED | 4 | 0 |
| C | Pattern Miner | `tracker/PHASE-C-pattern-miner.md` | LOCKED | 15 | 8 |
| N | Test Your Cascade | `tracker/PHASE-N-test-your-cascade.md` | LOCKED | 7 | 2 |
| D | Pattern Registry | `tracker/PHASE-D-pattern-registry.md` | LOCKED | 9 | 3 |
| O | Cascade discovery | `tracker/PHASE-O-cascade-discovery.md` | LOCKED | 6 | 2 |
| P | Recurrence | `tracker/PHASE-P-recurrence.md` | LOCKED | 3 | 0 |
| Q | Unexpected and anomalies | `tracker/PHASE-Q-unexpected-anomalies.md` | LOCKED | 3 | 1 |
| R | Cascade views and evidence | `tracker/PHASE-R-cascade-views.md` | LOCKED | 4 | 2 |
| E | AI review | `tracker/PHASE-E-ai-review.md` | LOCKED | 4 | 2 |
| F | Human review | `tracker/PHASE-F-human-review.md` | LOCKED | 5 | 1 |
| S | Cascade in review, registry and sharing | `tracker/PHASE-S-cascade-knowledge.md` | LOCKED | 3 | 0 |
| G | Revalidation | `tracker/PHASE-G-revalidation.md` | LOCKED | 4 | 1 |
| T | Incremental discovery | `tracker/PHASE-T-incremental.md` | LOCKED | 2 | 1 |
| H | Relationships | `tracker/PHASE-H-relationships.md` | LOCKED | 4 | 2 |
| I | Research sharing | `tracker/PHASE-I-research-sharing.md` | LOCKED | 7 | 2 |
| I-cases | De-identified case sharing | `tracker/PHASE-I-cases-de-identified-case-sharing.md` | LOCKED | 4 | 2 |
| J | External validation | `tracker/PHASE-J-external-validation.md` | LOCKED | 4 | 2 |
| K | Links to other apps | `tracker/PHASE-K-links-to-other-apps.md` | LOCKED | 3 | 2 |
| L | Hardening and docs | `tracker/PHASE-L-hardening-and-docs.md` | LOCKED | 5 | 3 |
| U | Evidence robustness | `tracker/PHASE-U-evidence-robustness.md` | LOCKED | 6 | 4 |
| V | Cohort comparison | `tracker/PHASE-V-cohort-comparison.md` | LOCKED | 5 | 3 |
| W | Research workbench | `tracker/PHASE-W-research-workbench.md` | LOCKED | 5 | 4 |
| X | Cross-dataset knowledge | `tracker/PHASE-X-cross-dataset.md` | LOCKED | 5 | 4 |
| Y | Trajectories and treatments | `tracker/PHASE-Y-trajectories-treatments.md` | LOCKED | 5 | 5 |
| Z | Pattern assistant | `tracker/PHASE-Z-pattern-assistant.md` | LOCKED | 3 | 3 |

Total 133 live rows. For Test Your Cascade: phases A, B, then M, then rows C0 to C2, then N (N7 also needs D2).

## Logs

`tracker/LOG.md` (newest first); older: `docs/archive/LOG.md` (write only).
