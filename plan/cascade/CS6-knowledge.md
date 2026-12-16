## CS6. Registry, AI review, sharing, incremental discovery

**Registry:** every saved cascade is a Draft with a stable ID (§5.3, PD-4). New kinds: `cascade`, `recurrence`, `hypothesis`. Stored: element definitions, relationship type, method and parameters, patients, statistics, quality report, example references, AI and human reviews, external evaluations. Statuses stay as PD-5 and PD-6; "externally validated" is the PD-16 track, not a new status. Verification never carries to another dataset.

**AI review** (§5.5) also asks: codes appropriate, order meaningful, confounders, healthcare-use or recording bias, conclusions supported by the numbers, alternative explanations. No invented evidence; literature recall stays labelled unverified.

**Share for Research:** packages A, B, C are modes 1, 2, 3 of §7, with the same gates. Outside researchers return assessment, critique, replication, contradiction or validation on other data as a file linked to `PAT-id@vN` (§7).

**Incremental discovery:** when a batch arrives, recompute only patterns whose codes appear in it, add an evidence run, show the trend across versions (§5.4).

**Performance:** dataset-scoped runs, elements not re-parsed, indexes on patient, code and time, cached element counts, asynchronous long runs. Correctness on current data comes before distribution.
