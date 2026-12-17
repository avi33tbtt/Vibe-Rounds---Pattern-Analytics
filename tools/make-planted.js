// Row C0: builds the planted-pattern fixture (40 synthetic patients, no randomness) into test/fixtures/planted/.
// Run: node tools/make-planted.js        Writes bundle.json and expected.json. Synthetic data only, not clinical (PD-8, PD-34).
// Every pattern is defined by patient-number sets, so each expected count can be checked by hand (see expected.json "how").
'use strict';
const fs = require('fs');
const path = require('path');

const N = 40;
const pid = (i) => `pp${String(i).padStart(2, '0')}`;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
const TAG = { tag: [{ system: 'urn:vcf:tag', code: 'synthetic', display: 'Synthetic test data, not a real patient' }] };
const SNOMED = 'http://snomed.info/sct';
const CODES = {
  dm2: ['44054006', 'Diabetes mellitus type 2'], obesity: ['414916001', 'Obesity'], htn: ['38341003', 'Hypertensive disorder'],
  ckd: ['709044004', 'Chronic kidney disease'], rhinitis: ['367498001', 'Seasonal allergic rhinitis'], sprain: ['44465007', 'Sprain of ankle'],
  fever: ['386661006', 'Fever'], hypothermia: ['386689009', 'Hypothermia']
};
const day = (base, plus) => new Date(Date.parse(`${base}T00:00:00Z`) + plus * 86400000).toISOString().slice(0, 10);

// Planted sets (patient numbers)
const SETS = {
  dm2: range(1, 20),
  hba1c: [...range(1, 16), ...range(21, 24)],        // 16 of 20 with DM2, 4 of 20 without: odds ratio (16*16)/(4*4) = 16
  obesity: range(21, 36), htn: range(25, 40),         // both = 25..36 (12); obesity-only 21..24; HTN-only 37..40
  ckd: range(25, 32),                                 // 8 patients, each after HTN, which is after obesity: sequence of three
  rhinitis: [...range(1, 10), ...range(21, 30)],      // independent of sprain: 10 / 10 / 10 / 10
  sprain: [...range(1, 5), ...range(11, 15), ...range(21, 25), ...range(31, 35)],
  anomaly: [5]                                        // fever and hypothermia on the same day: only this patient
};
const NO_ONSET = 38;                                  // HTN with no date: kept, but cannot be used for time analysis

const cond = (i, key, onset) => {
  const [code, display] = CODES[key];
  const r = { resourceType: 'Condition', id: `c-${key}-${pid(i)}`, meta: TAG, clinicalStatus: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active' }] },
    code: { coding: [{ system: SNOMED, code, display }] }, subject: { reference: `Patient/${pid(i)}` } };
  if (onset) r.onsetDateTime = onset;
  return r;
};
const entries = [];
for (let i = 1; i <= N; i++) entries.push({ resourceType: 'Patient', id: pid(i), meta: TAG, gender: i % 2 ? 'male' : 'female', birthDate: `${1950 + i}-01-01` });
for (const i of SETS.dm2) entries.push(cond(i, 'dm2', day('2018-06-01', i)));
for (const i of SETS.hba1c) entries.push({ resourceType: 'Observation', id: `o-hba1c-${pid(i)}`, meta: TAG, status: 'final',
  code: { coding: [{ system: 'http://loinc.org', code: '4548-4', display: 'Hemoglobin A1c' }] }, subject: { reference: `Patient/${pid(i)}` },
  effectiveDateTime: day('2020-01-01', i), valueQuantity: { value: 8.2, unit: '%', system: 'http://unitsofmeasure.org', code: '%' } });
for (const i of SETS.obesity) entries.push(cond(i, 'obesity', day('2015-01-01', i)));
for (const i of SETS.htn) entries.push(cond(i, 'htn', i === NO_ONSET ? null : SETS.obesity.includes(i) ? day('2016-03-01', i) : day('2017-01-01', i)));
for (const i of SETS.ckd) entries.push(cond(i, 'ckd', day('2018-01-01', i)));
for (const i of SETS.rhinitis) entries.push(cond(i, 'rhinitis', day('2019-04-01', i)));
for (const i of SETS.sprain) entries.push(cond(i, 'sprain', day('2019-09-01', i)));
for (const i of SETS.anomaly) { entries.push(cond(i, 'fever', '2021-02-10')); entries.push(cond(i, 'hypothermia', '2021-02-10')); }

const inter = (a, b) => a.filter((x) => b.includes(x));
const table = (a, b) => { const ab = inter(a, b).length; return { a_and_b: ab, a_only: a.length - ab, b_only: b.length - ab, neither: N - a.length - b.length + ab }; };
const expected = {
  note: 'Synthetic, planted answers (PD-34). Patient numbers are pp01..pp40. Counts are patients. Nothing here is clinical.',
  patients: N,
  codes: Object.fromEntries(Object.entries(CODES).map(([k, v]) => [k, { system: SNOMED, code: v[0] }])),
  association_dm2_hba1c: { loinc: '4548-4', table: table(SETS.dm2, SETS.hba1c), odds_ratio: 16, how: '(16*16)/(4*4)' },
  order_obesity_before_htn: { both: inter(SETS.obesity, SETS.htn).length, obesity_first: 12, htn_first: 0, same_time: 0, how: 'every obesity onset is on 2015, every HTN onset on 2016 or later, for patients 25..36' },
  sequence_obesity_htn_ckd: { patients: SETS.ckd.length, patient_numbers: SETS.ckd, how: 'CKD 2018 after HTN 2016 after obesity 2015, patients 25..32' },
  no_effect_rhinitis_sprain: { table: table(SETS.rhinitis, SETS.sprain), odds_ratio: 1, must_not_be_supported: true, how: '(10*10)/(10*10)' },
  patient_anomaly: { patient: pid(5), codes: [CODES.fever[0], CODES.hypothermia[0]], only_this_patient: true },
  missing_date: { patient: pid(NO_ONSET), element: 'htn', excluded_from_time_analysis: true },
  fixed_dates: { dm2_onset: 'day(2018-06-01, patient number)', note: 'dates are base date plus the patient number in days; see tools/make-planted.js' }
};

if (require.main === module) {
  const dir = path.join(__dirname, '..', 'test', 'fixtures', 'planted');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'bundle.json'), JSON.stringify({ resourceType: 'Bundle', type: 'collection', meta: TAG, entry: entries.map((resource) => ({ resource })) }, null, 2) + '\n');
  fs.writeFileSync(path.join(dir, 'expected.json'), JSON.stringify(expected, null, 2) + '\n');
  console.log(`planted fixture: ${entries.length} resources, ${N} patients`);
}
module.exports = { SETS, CODES, N };
