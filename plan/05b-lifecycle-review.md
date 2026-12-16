## 5. The core design (continued)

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
