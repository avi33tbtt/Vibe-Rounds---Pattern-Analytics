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
