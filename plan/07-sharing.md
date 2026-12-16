## 7. Research sharing and validation

| Mode | Contents | Default |
|------|----------|---------|
| 1. Pattern only | definition and codes, method and parameters, population statistics and effect sizes (small cells hidden), temporal analysis, missingness and data-quality report, AI assessment and human-review status, limitations, version history | **on** |
| 2. Pattern + aggregate data | mode 1 plus counts, distributions and stratification tables (age band, sex) with small-cell suppression | off (`SHARE_AGGREGATE_ENABLED`) |
| 3. Pattern + de-identified cases | mode 2 plus relevant patient timelines, BP/lab series, encounter history, diagnostic records, per PD-15 | off, needs governance row and attestation (`SHARE_CASES_ENABLED`) |
| 4. Research collaboration | controlled access to approved research data | **not built in v1**: the package manifest only records the intent and the contact; no data access mechanism |

Package = a zip: `manifest.json` (pattern id and version, definition hash, mode, files with SHA-256, app version, dataset version label, review statuses with names of reviewers only if the owner enables it, created time), `pattern.json`, `evidence.json`, `README.txt` (limitations, intended use, "association not causation", licence line), plus mode-specific files. A public-sharing check refuses anything but mode 1 or 2 plus synthetic cases.

Validation lifecycle: Registry, export package, external researcher evaluates, independent validation or replication, result file imported and linked to `PAT-id@vN` through the package checksum. Result file schema: pattern id and version, definition hash, dataset label, result, effect-size summary (optional), method notes, evaluator. A result whose hash does not match the version is rejected, not attached. The Registry card shows: discovered in dataset A, AI reviewed, human verified, shared, replicated in B, not replicated in C. Internal verification and external validation are shown as two separate tracks (PD-16).
