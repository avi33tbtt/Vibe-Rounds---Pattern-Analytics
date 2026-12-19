# Phase Q: Unexpected and anomalies

Status: **OPEN** (waits for "start phase Q"). Rules: `TRACKER.md`. Ref files: `PLAN.md` table.

| ID | Needs | Size | Task (one chunk) | Status | Date | Ref | Notes |
|----|-------|------|------------------|--------|------|-----|-------|
| Q3a | Q2 | S | `miner-patient.js` part 3a: `comparableGroup(target, patients, params)`: reference group of the same sex and age band (`stratumOf`, miner-unexpected.js), optional same-band encounter count; target left out of its own reference; `min_reference` (never under 5) refuses a group too small; masked counts only; tests | TODO |  | CS3 | PD-26 |
| Q3b | Q3a | S | `miner-patient.js` part 3b: `trajectoryDifference(target, reference, params)`: readings of one unit as change from each patient's first reading over `window_days`, target against the reference median and MAD (robust z at each offset, largest reported); `min_points`, units never converted; planted test | TODO |  | CS3 | PD-26 |
| Q3c | Q3b | S | `miner-patient.js` part 3c: `patientTrajectory(...)` joins 3a and 3b into one patient-scope result (needs_investigation, population_finding false, no p or q), masked view with counts only, owner view with detail; tests | TODO |  | CS3 | PD-26 |
