# VibeRounds Pattern Analytics: Tracker (index)

Prototype. Synthetic or de-identified, ethically approved and legally permitted data only. Not for clinical use.
Repo: https://github.com/avi33tbtt/Vibe-Rounds---Pattern-Analytics. Plan (do not read whole): `PLAN.md`.
Reference repos (clone only when a row's Notes name a file to copy): cohort app `5536c27`, Case app `52a724f`.

## READ THIS FIRST (rules for Claude; this index stays under about 6 KB)

1. Trigger: the owner says **"do next"**. Do exactly one row, then stop.
2. Read only: this file, then **only the one phase file** that holds the next row, then only the `PLAN.md` section named in that row's Ref (`sed -n '/^## 5\./,/^## 6\./p' PLAN.md`). Never read other phase files, `docs/TRACKER_ARCHIVE.md`, `index.html` or a copied module whole (use `grep -n` then `sed -n`).
3. **SPLIT RULE (protects the owner's free Claude limit).** Every row has a Size: `S`, `M` or `L`.
   - `S` = fits the chunk guard below. Build it.
   - **`M` or `L` (medium or above) is never built directly. It is split first**, in its own short session that changes only the tracker: mark the parent `SPLIT`, add child rows (`C3a`, `C3b`, ...) each sized `S`, set the first child as next, deliver the updated phase file and stop. The build happens in the following "do next" sessions.
   - A `Needs` entry that names a `SPLIT` row means all of its children are `DONE`.
   - Any row that turns out bigger than expected while reading is also split at once, before any code is written. Never half-build and never carry on past the guard.
4. **Chunk guard (an `S` row must fit all):** at most about 250 changed lines of source and 120 of test; at most 2 source files plus 1 test file; at most one UI section (about 250 lines of `index.html`) and one new endpoint family; reads at most about 400 lines of other files; no exploring beyond the row; no refactors of finished rows.
5. **Pick** the first `TODO` row, in phase order then row order, whose Needs are all `DONE` and whose phase is OPEN. `LOCKED` phases wait for "start phase X". Rows marked (YOU) are the owner's; never mark them `DONE`.
6. **Conventions:** single-file modules, `--selftest` per module, parameterised SQL only, scoped read-only views only, every route audited and permission-checked, no new dependency without the owner's OK, no `localStorage` for patient data, no invented clinical content (PD-8). Never weaken a safeguard (consent gate, read-only role, small-cell rule, audit, append-only history, sharing gates). Statistical functions are tested against hand-computed values.
7. **Verify lightly:** run only the new or edited tests plus safety tests the row names. Never the whole suite. The LLM is never called in tests (stub). Never claim a pass that was not seen.
8. **Deliver** one zip `pa-<id>-<date>.zip` of repo-relative new and changed files only, always including the updated phase file, this index (snapshot line only) and `tracker/LOG.md`. Finished row: delete it from the phase file and append it to `docs/TRACKER_ARCHIVE.md` (`>>`). One new log line, 200 characters max. Show `unzip -l`. Summary 2 to 4 sentences, then: "Extract at the repo root, commit, push." If the owner says "push direct", commit and push instead and log "pushed direct".
9. Replies short: no recap of finished work, no long code echo. One row in flight at a time.

Other commands: `status` (snapshot and next row only), `redo <id>`, `skip <id>`, `split <id>`, `start phase <X>`, `unlock all` (opens every phase except I-cases), `done <id>`, `do next x2` (only when both next rows are `S` and tiny: docs, tests or a few lines).

Legend: `TODO` `IN PROGRESS` `DONE` `BLOCKED` `SKIPPED` `SPLIT` `LOCKED`. Size: `S` `M` `L`.

## SNAPSHOT

- Last delivered: A3d (2026-12-16). Repo has `LICENSE`, `PLAN.md`, `DECISIONS.md`, `README.md`, `.env.example`, `security.js` (copy), `login.html` (copy), `package.json`, `server.js`, `index.html`, `test/`, `TRACKER.md`, `tracker/`, `docs/`.
- **Next row: A3e** (`tracker/PHASE-A-foundation.md`), size S.
- Open phase: A. All others LOCKED.
- Decisions PD-1 to PD-18 and the section 3 answers: **ACCEPTED 2026-12-16** (all defaults). No open questions. Phase I-cases still needs its own "start phase I-cases".

## PHASES

| Phase | Name | File | Status | Rows | Need split first (M/L) |
|-------|------|------|--------|------|------------------------|
| A | Foundation | `tracker/PHASE-A-foundation.md` | OPEN | 8 | 1 |
| B | Data in, contextual elements | `tracker/PHASE-B-data-in-contextual-elements.md` | LOCKED | 9 | 3 |
| C | Pattern Miner | `tracker/PHASE-C-pattern-miner.md` | LOCKED | 15 | 8 |
| D | Pattern Registry | `tracker/PHASE-D-pattern-registry.md` | LOCKED | 9 | 3 |
| E | AI review | `tracker/PHASE-E-ai-review.md` | LOCKED | 4 | 2 |
| F | Human review | `tracker/PHASE-F-human-review.md` | LOCKED | 5 | 1 |
| G | Revalidation | `tracker/PHASE-G-revalidation.md` | LOCKED | 4 | 1 |
| H | Relationships | `tracker/PHASE-H-relationships.md` | LOCKED | 4 | 2 |
| I | Research sharing | `tracker/PHASE-I-research-sharing.md` | LOCKED | 7 | 2 |
| I-cases | De-identified case sharing | `tracker/PHASE-I-cases-de-identified-case-sharing.md` | LOCKED | 4 | 2 |
| J | External validation | `tracker/PHASE-J-external-validation.md` | LOCKED | 4 | 2 |
| K | Links to other apps | `tracker/PHASE-K-links-to-other-apps.md` | LOCKED | 3 | 2 |
| L | Hardening and docs | `tracker/PHASE-L-hardening-and-docs.md` | LOCKED | 5 | 3 |

Total 81 live rows (SPLIT parents not counted). Rows marked M or L are split by a "do next" session before they are built, so expect extra child rows to appear.

## Logs

`tracker/LOG.md` (last 10 lines, newest first). Older: `docs/TRACKER_ARCHIVE.md` (write only).
