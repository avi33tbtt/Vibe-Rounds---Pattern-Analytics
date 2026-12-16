# VibeRounds Pattern Analytics: Plan and Tracker

Prototype. Synthetic or de-identified, ethically approved and legally permitted data only. Not for clinical use.
Project repo: https://github.com/avi33tbtt/Vibe-Rounds---Pattern-Analytics
Cohort app (read-only reference, source of copied modules): https://github.com/avi33tbtt/VibeRounds-Clinical-Analytics-App (pinned `5536c27`, 2026-12-15)
Case app (read-only reference, same conventions): https://github.com/avi33tbtt/VibeRounds-Case-Based-Clinical-Analytics-App (pinned `52a724f`, 2026-12-16)
Plan written: 2026-12-16. Owner and content owner: Avinash (`avi33tbtt`).

How to use this file: sections 1 to 10 are the **plan** (read only the section a row's Ref column names). Section 11 points to the **tracker**, which lives in `TRACKER.md` and `tracker/` (small files, read first). Same working style as the Case app: one row per session, "do next", small chunks that fit free-plan limits.

---

## 1. What the app is (one paragraph)

Pattern Analytics takes FHIR data and turns it into **reviewed, reusable clinical pattern knowledge**. It discovers statistical relationships and anomalies in a dataset (associations, sequences, temporal relationships, unexpected findings), stores each one as a **versioned pattern** in a **Pattern Registry** with full provenance, passes it through an **AI review** and a **human review**, **revalidates** it when new data arrives, relates patterns to each other, and lets a pattern (with optional supporting evidence) be **shared as a research package** so others can evaluate or replicate it. The pipeline: raw patient data, discovered relationships, reviewed knowledge, reusable analytical intelligence, independent validation.

Idea in one line: **FHIR (structure) + terminology (meaning) + context + time = a Contextual Clinical Element; patterns are computed over those elements and kept as knowledge.**

## 2. Decisions (prefix `PD-`; row A1 copies these into `DECISIONS.md`)

**Status: ACCEPTED by the owner on 2026-12-16** ("accept recommended option"): PD-1 to PD-18 stand as written. Never edit an accepted row; add a superseding row (`PD-19 supersedes PD-x`) and say why.

| ID | Decision | Accepted position |
|----|----------|-------------------|
| PD-1 | New repo or extend an app? | **New repo** `Vibe-Rounds---Pattern-Analytics` (the "next app in Vibe Rounds"). Copy needed modules from the cohort and Case apps at pinned commits with a staleness test (no submodules, as CD-2). Do not drag cohort features along. |
| PD-2 | Stack | Same as the other apps: Node 18+, Express 5, `pg`, `dotenv`, one `index.html` with plain scripts, no build step, every module has `--selftest`, `npm test`, `npm run smoke`. No new dependency without the owner's OK. |
| PD-3 | Database | **Same import table shape** as the cohort app (`fhir_*_<batch>`), so one imported batch works in all apps (same or separate database). Pattern Analytics adds only its own `pa_*` tables (section 6). |
| PD-4 | Pattern identity | Every pattern has a **permanent ID** (`PAT-000001`) and an integer **version**. A pattern's definition is canonical JSON plus a SHA-256 `definition_hash`. Any change to codes, time rule, scope or parameters = **new version** (same ID). Citations, shares and validations always point to `PAT-id@vN`. Versions are never edited or deleted. |
| PD-5 | Three separate statuses | **Statistical** (supported by the data?), **AI assessment** (clinically plausible?), **Human** (qualified reviewer approved the interpretation?). Stored in separate columns, changed by separate code paths. **LLM verification never turns an association into clinical truth** and can never set the human status or the statistical status. |
| PD-6 | Lifecycle label (derived, not stored) | Draft, AI Reviewed, Human Verified, Rejected, Needs Investigation, Revalidation Required. Computed from the three statuses plus the latest evidence run (section 5.3). |
| PD-7 | Append-only history | Evidence runs, AI reviews, human reviews, revalidations and external evaluations are **append-only** rows. Nothing silently overwrites a past verification. A human verification is pinned to a pattern version **and** an evidence run id. |
| PD-8 | Clinical content | All clinical wording, code lists, thresholds and AI prompts are **demo content** until the content owner (Avinash) reviews them (as CD-8). "Human Verified" in this app means **a named signed-in reviewer approved it in the app**; it is not a regulatory or clinical-governance approval and the UI says so. |
| PD-9 | Not causal | Output language is "associated with", "followed by within N days", never "causes". Every pattern carries a limitations block (confounding not adjusted, selection, coding practice, missingness, multiple testing). v1 reports **crude** (unadjusted) statistics only. |
| PD-10 | Small-cell rule | Counts under **5 patients** are hidden (`<5`) in anything shown outside the owner's own signed-in session and in every share package (as in the cohort app). Patterns whose key cell is below 5 get statistical status `insufficient_data`, not `unsupported`. |
| PD-11 | Multiple testing | Discovery runs test many candidate pairs. Each run records the number of tests and reports a **false-discovery-rate adjusted q-value** next to the raw p. A pattern is `supported` only if it passes the thresholds in the run's parameters (defaults in section 5.2, all demo values). |
| PD-12 | Time is not one thing | A contextual element keeps its **time kind**: `effective` (Observation.effective[x], Procedure.performed[x]), `onset` (Condition.onset[x]), `recorded` (recordedDate, issued, meta.lastUpdated), `encounter` (Encounter.period). Kinds are never merged or substituted silently. Each element also keeps its **precision** (year, month, day, instant). Same-day events at day precision are "same day", not "before". |
| PD-13 | LLM policy | Same shape as the Case app (CD-6, browser-side AI): off by default (`LLM_PATTERN_REVIEW_ENABLED=false`); the model call runs **from the browser** with the person's own endpoint and key; the server builds and previews the request, checks the reply against a schema, and audits. **Default payload is aggregate only** (pattern definition, counts, effect sizes, data quality), never patient-level rows. Patient-level text to an LLM is not planned. |
| PD-14 | Sharing policy | Sharing is **export of a package file** in v1 (no network transfer, no server-to-server sync). Four modes (section 7). **Default and only enabled-by-default mode: Pattern only.** Aggregate needs `SHARE_AGGREGATE_ENABLED=true`. De-identified cases need `SHARE_CASES_ENABLED=true` **and** a recorded governance approval **and** an attestation. Public sharing uses aggregate or synthetic cases only. Every export is audited and has a manifest with checksums. |
| PD-15 | De-identification | Removing names and IDs is **not** de-identification. Rare combinations and exact timestamps can re-identify. Case export therefore: replaces ids with per-package random keys, shifts dates per patient (offset kept only for within-patient intervals), coarsens ages, drops free text and extensions, applies a k-anonymity check on quasi-identifiers and refuses to export when it fails. These reduce risk; they are **not a certification** and the user remains responsible (as CD-11). |
| PD-16 | Internal verification is not external validation | Two separate tracks. Human Verified = internal review. **External validation** is a list of independent evaluations: dataset, result (`replicated`, `partly_replicated`, `not_replicated`, `inconclusive`), who, when, package checksum. A pattern can be Human Verified and not replicated at once; both show. |
| PD-17 | Data-use rule | Only de-identified, ethically approved and legally permitted data (as CD-11). Import tab notice plus attestation checkbox that blocks import until ticked. |
| PD-18 | Roles | Reuse `security.js` roles: `admin`, `reviewer` (`patterns:review`), ordinary user. New permissions: `patterns:run` (start discovery), `patterns:ai-review`, `patterns:share`, `patterns:share-cases` (admin only by default), `patterns:external-eval` (record external results). A reviewer cannot approve a pattern they themselves created if `REQUIRE_SECOND_REVIEWER=true` (default false in the prototype, true recommended for real use). |

## 3. Questions and answers (all answered 2026-12-16: the default was accepted for every row)

| # | Question | Accepted answer |
|---|----------|---------|
| 1 | Same database as the cohort app? | Separate database, same `fhir_*_<batch>` shape (PD-3). |
| 2 | Pattern ID format | `PAT-` plus 6 digits, assigned by a database sequence. |
| 3 | First data to demo on | The synthetic DM2 / HTN / CKD bundles from the cohort app fixtures; row C0 builds a small planted-pattern fixture so every algorithm has a known right answer. |
| 4 | Is case-level sharing wanted in v1? | Built late (phase I, rows I8 to I10), off by default, and `LOCKED` until the owner says "start phase I-cases" (the default is accepted, and that phase still needs its own go-ahead). |
| 5 | Validation network: files only, or live exchange? | Files only in v1 (import an evaluation result file against a package checksum). Live exchange is out of scope. |
| 6 | Second reviewer required? | Off by default (PD-18); switch in `.env`. |

## 4. Architecture

```
FHIR import (fhir_*_<batch>)                          [copied from cohort app]
      |  scoped read-only views (one per resource; read-only DB role as second guard)
      v
Contextual Clinical Element layer (cce.js)            FHIR element + terminology + context + time
      |
      v
Pattern Miner (miner-*.js)                            associations | sequences | temporal | anomalies
      |  every candidate -> canonical definition + evidence run
      v
Pattern Registry (pa_* tables)                        Draft -> AI Reviewed -> Human Verified / Rejected / Needs Investigation
      |        |             |
      |        |             +--> Revalidation (new data -> new evidence run, history kept)
      |        +----------------> Pattern relationships (graph)
      v
Research Sharing (package export, 4 modes)  -->  Validation (external evaluation results, linked to PAT-id@vN)
```

One Node (Express) server (`server.js`), PostgreSQL, one page (`index.html`) with BEGIN/END section markers like the other apps. Analytics read imported data only through scoped read-only views and parameterised SQL. The AI model is called from the browser (PD-13). Tabs: Data (import, batches), Elements (dictionary), Discover, Registry, Review, Revalidate, Relationships, Share, Validation, About.

### 4.1 Layer table (the shared abstraction)

| Layer | Responsibility | Module |
|-------|----------------|--------|
| FHIR | Structural interoperability (where is it stored: `Observation.valueQuantity`) | import (copied) |
| Terminology | Semantic interoperability (LOINC, SNOMED CT, ICD-10, RxNorm, CVX) | `terminology.js`, `knowledge.js` (copied) |
| Contextual element | Meaning plus relationships: patient, encounter, value, unit, status | `cce.js` (new) |
| Time | Longitudinal dimension with kind and precision (PD-12) | `cce-time.js` (new) |
| Analytics | Computation and discovery | `miner-*.js` (new) |
| Pattern registry | Knowledge preservation | `registry.js` (new) |
| Research layer | Independent evaluation | `share-*.js`, `validation.js` (new) |

### 4.2 Modules to copy from the cohort and Case apps (pinned, with a staleness test)

| Module | From | Use |
|--------|------|-----|
| `security.js` | cohort | auth, roles, audit, SQL guard |
| `terminology.js`, `knowledge.js`, `terminology-files.js` | cohort | code systems, hierarchy, loaders |
| `pattern-blocks.js`, `pattern-query.js` | cohort | code blocks and the validated block-to-query layer (candidate vocabulary for the miner) |
| `interop/` (adapter, `vibe-emr.json`, `hapi.json`, PROVENANCE) | cohort | FHIR source reading |
| `import-core.js`, `case-file-routes.js` | Case app | chunked import with report |
| `case-scope.js` | Case app | scoped-view idea (adapted: scope = dataset batch, not one case) |
| `lab-ranges.js` | Case app | abnormal flags for lab elements |
| `case-handoff-link.js` | cohort | open a pattern's example patient in the Case app |

Rule: copy, do not edit in place; changes go through a row that says so. `test/copy-staleness.test.js` compares each copy to a pinned hash.

## 5. The core design

### 5.1 Contextual Clinical Element (CCE)

One row per clinical fact, built from the imported resources:

```
{ patient, encounter, resource ('Condition'|'Observation'|'MedicationRequest'|'Procedure'|'Encounter'|...),
  system, code, display,                 // terminology
  value_num, unit, value_code, flag,     // context (lab values, flags from lab-ranges.js)
  t, t_kind ('effective'|'onset'|'recorded'|'encounter'), t_precision, t_end,   // time
  source_ref }                           // resource id, for drill-down and provenance
```

A view `cce_<batch>` is built per batch. Rules: the **primary time** of each resource type is fixed in one table (`cce-time.js`, owner-reviewable) and the chosen kind is always carried; missing time is kept as `t = null` and counted in the missingness report, never guessed. Terminology: codes are compared within the same system; cross-system equivalence only through a loaded link table and shown as such.

### 5.2 Pattern kinds and algorithms (crude statistics only, PD-9)

| Kind | Question | Method (v1) | Output |
|------|----------|-------------|--------|
| Association | Do A and B occur together in the same patients more than expected? | 2x2 table over patients, support, confidence, lift, odds ratio with 95% CI (Woolf, Haldane correction), Fisher exact when any cell < 10; FDR (Benjamini-Hochberg) across the run | counts, effect sizes, q |
| Sequence | Does B follow A? | Per patient first A then first B after A within window W; counts A-then-B, B-then-A, simultaneous (day precision), neither; ratio and exact sign test on ordered pairs | ordered counts, direction ratio |
| Temporal | How do values or events change around an event? | Pre/post windows around an anchor (diagnosis, drug start): median change in a lab, rate of events before vs after, time-to-event distribution summaries | window stats, n per window |
| Anomaly (unexpected) | Which pairs are unexpectedly frequent or rare, or which patient timelines are outliers? | Observed vs expected from marginals (standardised residual), rare-combination listing; patient-level outliers by value or interval z-score on a robust scale (median/MAD) | ranked list with counts |

Default thresholds (all **demo values**, stored in run parameters, never hard-coded): minimum 20 exposed patients, minimum cell 5, q < 0.05, lift >= 1.5 (or <= 0.67), window 365 days, minimum 70% of patients with a usable time for temporal kinds. Every run stores: dataset batch(es), dataset version (batch id plus row counts and a data hash), algorithm name and version, parameters, number of tests, start and end time, and who ran it.

Statistical status values: `supported`, `weak`, `unsupported`, `insufficient_data`, `not_run`.

### 5.3 Lifecycle (derived label, PD-6)

| Label | Rule |
|-------|------|
| Draft | has an evidence run; no AI review for the current evidence |
| AI Reviewed | an AI review exists for the current version and current evidence run; no human decision |
| Human Verified | latest human decision = `verified`, pinned to the current version and current (or accepted) evidence run |
| Rejected | latest human decision = `rejected` |
| Needs Investigation | latest human decision = `needs_investigation`, or flagged by the anomaly kind awaiting a decision |
| Revalidation Required | a newer evidence run exists whose status is weaker or unsupported, or data changed since the pinned run, and no one has re-decided |

Never shown as Human Verified without the reviewer's name, time, version and run id next to it.

### 5.4 Revalidation

When a new batch arrives (or the owner presses Revalidate), each chosen pattern version is recomputed against the new dataset version as a **new evidence run**, compared with the previous run, and classified: `remains_supported`, `weaker`, `unsupported`, `stronger_or_new_evidence`, `insufficient_data`. The previous verification is untouched; the label moves to Revalidation Required when the classification is `weaker` or `unsupported`, and a human re-decision is recorded as a new review row.

### 5.5 AI review (schema-checked, advisory only)

Input (aggregate only, previewed): pattern definition with codes and display names, counts, effect sizes, time rule, missingness and data-quality summary, limitations block. Required JSON output, validated by the server: `plausibility` (`plausible`, `questionable`, `implausible`, `cannot_judge`), `terminology_check` (codes match the stated meaning: yes, no, partly, with notes), `interpretation`, `possible_confounders[]`, `contradicting_considerations[]`, `literature_comparison` (**free text clearly labelled "model recollection, not verified citations"**; no citation is stored as fact), `suggested_followups[]`. Server checks: JSON shape, no claim of causation flagged by a phrase check, every code mentioned is in the input. Stored with model name, prompt version, timestamp, preview hash. Failure to parse = `error` row, never a silent pass.

### 5.6 Pattern relationships

Edge table between pattern ids: `co_occurs` (same codes in both), `refines` (hierarchy child of a code in the other), `precedes` (sequence chains A then B, B then C), `shares_element`, `contradicts` (opposite direction in the same pair), `manual` (reviewer-added with a note). Auto-edges are suggested from the registry and shown as `suggested` until a reviewer confirms. View: list plus a small SVG graph (no new dependency).

## 6. Data model (own tables, `pa_` prefix; created on start, `IF NOT EXISTS`)

| Table | Purpose | Key columns |
|-------|---------|-------------|
| `pa_pattern` | permanent identity | `id` (PAT-), `created_at`, `created_by`, `kind`, `current_version` |
| `pa_pattern_version` | one row per definition version | `pattern_id`, `version`, `definition` (jsonb), `definition_hash`, `title`, `created_at`, `created_by`; unique (`pattern_id`, `version`) and unique `definition_hash` per pattern |
| `pa_run` | one discovery or revalidation run | `id`, `batches`, `dataset_version` (hash and counts), `algorithm`, `algo_version`, `params` (jsonb), `n_tests`, `started_at`, `finished_at`, `run_by`, `kind` (`discovery`/`revalidation`) |
| `pa_evidence` | result for one pattern version in one run | `run_id`, `pattern_id`, `version`, `stats` (jsonb: counts, effect sizes, q), `stat_status`, `missingness` (jsonb), `time_summary` (jsonb), `sample_refs` (capped list of resource refs for drill-down) |
| `pa_review_ai` | append-only AI reviews | `pattern_id`, `version`, `evidence_id`, `model`, `prompt_version`, `preview_hash`, `output` (jsonb), `plausibility`, `created_at`, `created_by` |
| `pa_review_human` | append-only human decisions | `pattern_id`, `version`, `evidence_id`, `decision` (`verified`/`rejected`/`needs_investigation`), `note`, `limitations_ack` (bool), `reviewer`, `created_at` |
| `pa_revalidation` | comparison of runs | `pattern_id`, `version`, `from_evidence`, `to_evidence`, `classification`, `delta` (jsonb) |
| `pa_relation` | pattern graph | `from_id`, `to_id`, `kind`, `origin` (`auto`/`manual`), `state` (`suggested`/`confirmed`/`dismissed`), `note`, `created_by` |
| `pa_package` | exported research packages | `id`, `pattern_id`, `version`, `mode`, `manifest` (jsonb), `checksum`, `created_by`, `created_at` |
| `pa_governance` | approvals for case-level sharing | `id`, `package_id`, `approver`, `basis` (text), `approved_at`, `expires_at` |
| `pa_external_eval` | independent evaluation results | `pattern_id`, `version`, `package_checksum`, `dataset_label`, `result`, `evaluator`, `evaluated_at`, `file_checksum`, `recorded_by` |
| `pa_saved_view` | per-user saved filters | `owner_id`, `payload` |

Audit goes to the existing audit mechanism (copied `security.js`): `pattern.run`, `pattern.review.ai`, `pattern.review.human`, `pattern.revalidate`, `package.export`, `package.export.cases`, `eval.record`, with counts only, never patient data. Append-only tables get a database rule or trigger that rejects UPDATE and DELETE (tested).

## 7. Research sharing and validation

| Mode | Contents | Default |
|------|----------|---------|
| 1. Pattern only | definition and codes, method and parameters, population statistics and effect sizes (small cells hidden), temporal analysis, missingness and data-quality report, AI assessment and human-review status, limitations, version history | **on** |
| 2. Pattern + aggregate data | mode 1 plus counts, distributions and stratification tables (age band, sex) with small-cell suppression | off (`SHARE_AGGREGATE_ENABLED`) |
| 3. Pattern + de-identified cases | mode 2 plus relevant patient timelines, BP/lab series, encounter history, diagnostic records, per PD-15 | off, needs governance row and attestation (`SHARE_CASES_ENABLED`) |
| 4. Research collaboration | controlled access to approved research data | **not built in v1**: the package manifest only records the intent and the contact; no data access mechanism |

Package = a zip: `manifest.json` (pattern id and version, definition hash, mode, files with SHA-256, app version, dataset version label, review statuses with names of reviewers only if the owner enables it, created time), `pattern.json`, `evidence.json`, `README.txt` (limitations, intended use, "association not causation", licence line), plus mode-specific files. A public-sharing check refuses anything but mode 1 or 2 plus synthetic cases.

Validation lifecycle: Registry, export package, external researcher evaluates, independent validation or replication, result file imported and linked to `PAT-id@vN` through the package checksum. Result file schema: pattern id and version, definition hash, dataset label, result, effect-size summary (optional), method notes, evaluator. A result whose hash does not match the version is rejected, not attached. The Registry card shows: discovered in dataset A, AI reviewed, human verified, shared, replicated in B, not replicated in C. Internal verification and external validation are shown as two separate tracks (PD-16).

## 8. UI plan (single `index.html`, same look and tab idiom)

- **Data:** import with attestation, batches, dataset version and quality summary (missing time, missing codes).
- **Elements:** the contextual-element dictionary: code, system, display, count, time kinds present, precision, missingness.
- **Discover:** choose batch, kind, scope (code groups from the block catalog or all), parameters with the demo-value banner, run, progress, results list with counts. Every candidate shows its evidence and **Save as Draft** (or "save all that pass").
- **Registry:** searchable table (pattern, kind, lifecycle label, statistical status, AI assessment, human status, external validation badge, version). Pattern page: definition, evidence runs, review timeline, relationships, shares, validations. Filters by status and code.
- **Review:** AI review panel (preview, send from browser, result card) and human review form (evidence shown, limitations tick, decision, note).
- **Revalidate:** choose patterns and a new batch, run, comparison table.
- **Relationships:** list and SVG graph.
- **Share and Validation:** build a package (mode picker with the warnings), download, import an evaluation result.
- Rules: textContent only (no innerHTML with data), no browser storage for patient data, light and dark, 390 px and 1280 px, keyboard and screen-reader line per result card.

## 9. LLM disclaimer, consent and egress

Reuse the Case app flow (disclaimer, per-session acceptance, preview, audit). Disclaimer text version `PDISC-1` (drafted by Claude, **needs legal or ethics review before any use beyond synthetic data**): the model sees aggregate pattern data only; its output is advisory; it may be wrong, may recall literature inaccurately, and does not verify anything; it cannot approve a pattern. The server refuses AI review calls when the switch is off, without consent, or without a stored preview hash. Patient-level LLM review is **not** planned.

## 10. API sketch

| Route | Permission | Purpose |
|-------|-----------|---------|
| `POST /api/import/*` | import | copied import endpoints |
| `GET /api/elements?batch=` | app:access | element dictionary |
| `POST /api/discover` | patterns:run | start a run; returns run id |
| `GET /api/runs`, `GET /api/runs/:id` | app:access | runs and candidates |
| `POST /api/patterns` | patterns:run | save a candidate as Draft (new PAT or new version) |
| `GET /api/patterns`, `GET /api/patterns/:id` | app:access | registry, pattern page |
| `POST /api/patterns/:id/ai-preview`, `/ai-result` | patterns:ai-review | build preview; accept and check the browser's model reply |
| `POST /api/patterns/:id/human-review` | patterns:review | append decision |
| `POST /api/revalidate` | patterns:run | new evidence runs and comparison |
| `GET/POST /api/relations` | app:access / patterns:review | graph |
| `POST /api/packages` | patterns:share (cases: patterns:share-cases) | build and download package |
| `POST /api/external-evals` | patterns:external-eval | import a result file |
| `GET /api/audit` | admin | audit log |

## 11. TRACKER (moved)

The protocol and task list live in small files so a session never loads the whole plan:

- `TRACKER.md`: index, rules, split rule, snapshot, phase list (about 6 KB).
- `tracker/PHASE-*.md`: one file per phase with its task rows (read only the one holding the next row).
- `tracker/LOG.md`: recent log. `docs/TRACKER_ARCHIVE.md`: finished rows (write only).

Medium (`M`) and large (`L`) rows are split first, in a tracker-only session, so each build session stays small.

## 12. Done means (v1, phases A to H plus I1 to I7 and L)

1. A planted-pattern fixture is discovered with the expected counts and statuses, and the no-effect pairs are not marked supported.
2. A pattern can be saved as Draft, AI reviewed (stub in tests), human reviewed, and revalidated on a second dataset version, with every earlier row still present and unchanged.
3. The three statuses are stored and shown separately; no code path lets the AI step set a human or statistical status; Human Verified never appears without reviewer, time, version and run id.
4. Small cells (<5) never appear in the UI outside the signed-in owner's view, nor in any package.
5. A mode 1 and a mode 2 package export with a checksummed manifest; case-level export stays gated off and refuses every unsafe path in its tests.
6. `docs/KNOWN-LIMITS.md` and `docs/SECURITY-REVIEW.md` exist and say what the app does not guarantee.

## 13. What I verified and what I did not

Verified while writing this plan: the two reference repos cloned, their plan and tracker conventions (Case app `CASE_APP_PLAN_AND_TRACKER.md`, `DECISIONS.md`; cohort app `PLAN.md`, `PATTERNS_TRACKER.md`), the `fhir_*_<batch>` table shape, the `reviewer` role and `patterns:review` permission in the cohort app's `security.js`, and the existing `pattern-blocks.js` and `pattern-query.js` modules. Not verified: that every copied module runs standalone without its neighbours (row A3, A4, B1 and B3 find out and split if not); the choice of statistical thresholds (demo values, owner and a clinician or statistician should review them); whether any chosen zip approach needs a dependency (row I3).
