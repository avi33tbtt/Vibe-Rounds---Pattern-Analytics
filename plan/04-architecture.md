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
