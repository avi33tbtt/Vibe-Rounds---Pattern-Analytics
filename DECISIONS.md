# DECISIONS: VibeRounds Pattern Analytics

Prototype. Synthetic or de-identified, ethically approved and legally permitted data only. Not for clinical use.

Written by row A1 on 2026-12-16. Source: `PLAN.md` sections 2 and 3.
Status of every decision below: **ACCEPTED** by the repo owner (Avinash, `avi33tbtt`) on 2026-12-16 ("accept recommended option"), including the answers in the second table.
Rule for changes: never edit a row after it is accepted. Add a new row that supersedes it (`PD-19 supersedes PD-6`) and say why.

## Decisions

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

## Cascade decisions (added 2026-12-16)

PD-19 to PD-22, PD-24 and PD-26 come from the owner's Cascade specification. PD-23 and PD-25 were proposed by Claude and **accepted by the owner on 2026-12-19** ("accepted recommended"; change = new row).

| ID | Decision | Position |
|----|----------|----------|
| PD-19 | Where Cascade lives | A module inside this app (Pattern Analytics is taken to be "the Patterns app"). No separate app, no second data pipeline. |
| PD-20 | Data Cascade reads | Only the contextual elements (PD-12, §5.1), extended as CS2. A stored table replaces the view only if measured speed requires it. |
| PD-21 | Build order | Test Your Cascade before automatic cascade discovery. |
| PD-22 | v1 scope | Conditions, Observations and mixed. Medications and procedures later in the same engine. |
| PD-23 | Methods (accepted 2026-12-19) | PrefixSpan written in the repo, no new dependency. No Isolation Forest, regression, survival or causal methods in v1; strata only, so PD-9 holds. |
| PD-24 | Follow-up outcomes | "No B recorded", "B before A", "B after A", "same time", "insufficient follow-up" and "unknown" are never merged. |
| PD-25 | Episodes (accepted 2026-12-19) | Same patient and code within the episode gap = one episode. Demo gaps: Observation 1 day, Condition 30 days. |
| PD-26 | Population vs patient | Association mining and patient anomaly detection are separate operations; one patient is never a population finding. |

## Enhancement decisions (added 2026-12-17)

Added at the owner's request from a review of the plan and tracker. Detail is Claude's wording; a change is a new row.

| ID | Decision | Position |
|----|----------|----------|
| PD-27 | Future phases and variations | Phases U to Z come after the existing phases, U (robustness) first. A sensitivity variation is stored against the base version: it is not a new version (clarifies PD-4) and never changes a status by itself. |
| PD-28 | Evidence presentation | Dimensions are shown separately, with no combined confidence score. Conflicting results are surfaced, never replaced by the newest. |
| PD-29 | Comparisons | Cohort comparisons are crude and labelled so (PD-9). Adjusted analysis is a later, separately validated capability and needs a new decision. |
| PD-30 | Scope limits | No diagnosis, treatment or prescribing recommendation, unvalidated risk prediction, real-time alerts, general chatbot, second FHIR pipeline or live multi-site exchange. |

## Final-shape decisions (proposed by Claude 2026-12-18; PD-31 to PD-34 accepted by the owner 2026-12-19; change = new row)

| ID | Decision | Position |
|----|----------|----------|
| PD-31 | Order of work | One complete path for one question (§17) is built before automatic discovery. Extends PD-21. |
| PD-32 | Answer states | A tested question ends in one of the §17 states. Absence of a record is never a negative finding. |
| PD-33 | Bias checks | Crude figures are shown beside strata; no adjusted model (PD-9, PD-23, PD-29 stand). |
| PD-34 | Proof of correctness | Synthetic data with planted, null, confounded and non-replicating effects. It shows the machinery works, not that the app has clinical value. |
| PD-35 | Deleting a population (accepted 2026-12-18) | Only an admin deletes, after a plan and a typed confirmation. The imported tables, the element view and the stored summaries go. Patterns, runs and evidence stay: they hold masked counts, no patient data (append-only history, PD-4). A tombstone (name, counts, who, when) is kept, and a pattern whose run cites a deleted population shows "source data deleted" and cannot be revalidated on it. Accepted by the owner 2026-12-18 (row PP0). |
| PD-36 | Interestingness Score (accepted 2026-12-18) | A triage rank, CS8, to order patterns for investigation by eight separate components. It is not a confidence or truth score and never sets a status, enters the Evidence profile or a sharing package (PD-5, PD-28 stand). A component with no evidence is Not yet assessed, never 0 and never imputed; the score uses assessed components only and shows coverage. Weights are demo run parameters stored with a formula version. |

## Answers to the open questions (from plan section 3)

| # | Question | Accepted answer |
|---|----------|---------|
| 1 | Same database as the cohort app? | Separate database, same `fhir_*_<batch>` shape (PD-3). |
| 2 | Pattern ID format | `PAT-` plus 6 digits, assigned by a database sequence. |
| 3 | First data to demo on | The synthetic DM2 / HTN / CKD bundles from the cohort app fixtures; row C0 builds a small planted-pattern fixture so every algorithm has a known right answer. |
| 4 | Is case-level sharing wanted in v1? | Built late (phase I, rows I8 to I10), off by default, and `LOCKED` until the owner says "start phase I-cases" (the default is accepted, and that phase still needs its own go-ahead). |
| 5 | Validation network: files only, or live exchange? | Files only in v1 (import an evaluation result file against a package checksum). Live exchange is out of scope. |
| 6 | Second reviewer required? | Off by default (PD-18); switch in `.env`. |

## Consequences for later rows

- **A3, B1** (security, import): the attestation checkbox (PD-17) is a hard gate, not a banner; roles and permissions come from PD-18.
- **C-phase miner rows:** small-cell rule (PD-10), FDR (PD-11) and time kinds (PD-12) are tested, not just documented.
- **D, F rows:** history is append-only (PD-7) and the three statuses stay separate (PD-5); Human Verified is never shown without reviewer, time, version and run id.
- **E rows:** the AI step is aggregate-only, browser-side, off by default, and cannot set any other status (PD-5, PD-13).
- **I rows:** only mode 1 is on by default; aggregate and case-level sharing sit behind switches, and case-level sharing also needs the owner's "start phase I-cases" (PD-14, PD-15).
- **All clinical wording, code lists, thresholds and AI prompts** are demo content until Avinash reviews them (PD-8).

## Not decided here

- Legal wording of the AI disclaimer (`PDISC-1`): drafted by Claude, needs legal or ethics review before any use beyond synthetic data.
- Whether the Marketplace / CCIS export (row K3) matches the CCIS contract: checked when K3 is split.
