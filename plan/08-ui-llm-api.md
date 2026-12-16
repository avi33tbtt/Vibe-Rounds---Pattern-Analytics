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
