## CS4. Test Your Cascade (first Cascade feature built)

The researcher states a hypothesis; the app checks it against the data. Example: does recurrent hypertension precede CKD in patients with diabetes, and over what interval?

**Input:** cohort filter, ordered steps (2 to 4) of coded elements with optional value rule and minimum episodes, window and maximum step gap. Saved as canonical definition JSON with a hash (PD-4).

**Output:**
- eligible patients and why others were excluded;
- complete, partial (stopped at step k), alternative-order and not-followed-up counts (CS2 outcomes);
- time between steps (median, quartiles);
- association strength with uncertainty, against patients without the first step;
- alternative orders of the same steps side by side;
- supporting and contradicting example patients (signed-in owner only);
- data-quality report and limitations.

Rules: small cells hidden (PD-10). Finding the sequence shows neither cause nor clinical usefulness. A hypothesis result is labelled "pre-specified"; mined results are labelled "exploratory". Changing the definition after seeing results makes a new version.
