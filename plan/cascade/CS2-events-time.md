## CS2. Events, time and follow-up

Cascade reads only the contextual elements (`cce_<batch>`, §5.1), never raw FHIR JSON. Additions needed on top of §5.1 (row M2 lists what is missing): element family, FHIR element path, terminology system and original code, clinical status, start and end, recorded time kept apart from clinical time, data-quality flags. Originals and provenance are always kept. Numeric values keep unit, reference range and abnormal flag; HbA1c 6.5% and 12% stay different.

### Counting rules
- Missing data is never a negative finding.
- Duplicate imports collapse: same patient, system, code, clinical time, value, unit counts once.
- A DiagnosticReport and the Observations it references count once (the Observations).
- **Episode** (PD-25): same patient and code, events closer than the episode gap form one episode. Ten BP readings in a day are one episode. Readings, episodes, diagnoses and sequences are counted separately.

### Time
Windows: same encounter, same day, 7, 30, 90, 180, 365 days, custom, lifetime. Sequences also take a maximum gap between consecutive steps. Order uses PD-12 kinds and precision. Direction: A first, B first, same time, repeatedly both ways. Order is never read as cause.

### Outcome of each patient with A, for a later B (PD-24)
1. B after A inside the window.
2. B before A.
3. Same time.
4. No B recorded, follow-up long enough.
5. Insufficient follow-up.
6. Unknown (missing or unusable date).

Follow-up (proposed, demo): from A to the patient's last dated element, at least the window.
