// VibeRounds Pattern Analytics: lab flags on the Observation elements of one batch (row B9, plan 5.1).
// Ranges come from the copied lab-ranges.js: the range stored on the result, then its interpretation flag, then a demo
// default (LOINC only). Vital signs are not labs and are left out. `db` is anything with query(sql) -> { rows }.
// Only the checked batch suffix goes into SQL text. Only counts leave this module.
// Self-test: node cce-flags.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { resolveRange, judge, SEED_NOTE } = require('./lab-ranges');

const LOINC = 'http://loinc.org';

// Row PF2: only the parts of the resource that flagOf reads leave the database (category, referenceRange, interpretation and the one component
// whose code is the row's code), not the whole resource. The component is picked here with the same rule as flagOf: the first entry whose
// first coding code is the row's code (a lone component object counts as a list of one). Same flags as before, far fewer bytes.
function rowsSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `SELECT c.system, c.code, c.unit, c.value_num, c.t, p.gender, p.birth_date::text AS birth_date,
  jsonb_strip_nulls(jsonb_build_object('category', o.json_content -> 'category', 'referenceRange', o.json_content -> 'referenceRange',
    'interpretation', o.json_content -> 'interpretation', 'component', pick.item)) AS resource
FROM cce_${batch} c
JOIN fhir_observation_${batch} o ON o.fhir_resource_id = c.source_ref
LEFT JOIN fhir_patient_${batch} p ON p.patient_id = c.patient
LEFT JOIN LATERAL (
  SELECT x.item FROM jsonb_array_elements(CASE jsonb_typeof(o.json_content -> 'component') WHEN 'array' THEN o.json_content -> 'component'
    WHEN 'object' THEN jsonb_build_array(o.json_content -> 'component') ELSE '[]'::jsonb END) WITH ORDINALITY AS x(item, n)
  WHERE jsonb_typeof(x.item #> '{code,coding,0,code}') = 'string' AND x.item #>> '{code,coding,0,code}' = c.code
  ORDER BY x.n LIMIT 1
) AS pick ON true
WHERE c.resource = 'Observation' AND c.value_num IS NOT NULL`;
}

// Whole years at the time of the result; null when either date is missing or less than a full date.
function ageAt(birth, t) {
  if (!/^\d{4}-\d\d-\d\d/.test(birth || '') || !/^\d{4}-\d\d-\d\d/.test(t || '')) return null;
  const years = Number(t.slice(0, 4)) - Number(birth.slice(0, 4));
  return t.slice(5, 10) < birth.slice(5, 10) ? years - 1 : years;
}

const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const isVital = (r) => list(r.category).some((c) => list(c && c.coding).some((x) => x && x.code === 'vital-signs'));

// -> { flag: 'low' | 'normal' | 'high' | 'abnormal' | 'not judged', source } or null when the element is not a lab.
function flagOf(row) {
  const res = row.resource || {};
  if (isVital(res)) return null;
  // a component element has its own range and flag, never the parent's
  const part = list(res.component).find((c) => c && c.code && c.code.coding && c.code.coding[0] && c.code.coding[0].code === row.code);
  const own = part || res;
  // only a plain range: one limited by age or another group is not applied to everyone
  const ref = list(own.referenceRange).find((r) => r && !r.age && !r.appliesTo && (!r.type || list(r.type.coding).some((x) => x.code === 'normal')));
  const low = (ref && ref.low) || {};
  const high = (ref && ref.high) || {};
  const coded = list(own.interpretation).flatMap((i) => list(i && i.coding))[0];
  const range = resolveRange({
    code: row.code, unit: row.unit, sex: row.gender, ageYears: ageAt(row.birth_date, row.t),
    sourceLow: low.value, sourceHigh: high.value, sourceUnit: low.unit || low.code || high.unit || high.code,
    sourceFlag: coded && coded.code, useDemo: row.system === LOINC
  });
  return { flag: judge(row.value_num, range, row.unit), source: range.source };
}

// One pass over the numeric Observations of a batch (row N13). flags: Map of "system\ncode" -> { flags: { low: n, ... }, range_sources: { 'demo default': n, ... } }
// (labs only, as before). units: Map of "system\ncode" -> Map(unit -> number of numeric values), for every numeric code, vitals too.
const MIN_CELL = 5;                                   // small-cell rule (PD-10): a count under 5 is shown as '<5'
const MAX_UNITS = 20, MAX_UNIT_LENGTH = 40;           // a unit is a short label; anything longer is not offered as a suggestion
async function labScan(db, batch) {
  const flags = new Map(), units = new Map();
  for (const row of (await db.query(rowsSql(batch))).rows) {
    const key = `${row.system}\n${row.code}`;
    const u = typeof row.unit === 'string' ? row.unit.trim() : '';
    if (u && u.length <= MAX_UNIT_LENGTH) {
      if (!units.has(key)) units.set(key, new Map());
      units.get(key).set(u, (units.get(key).get(u) || 0) + 1);
    }
    const f = flagOf(row);
    if (!f) continue;
    if (!flags.has(key)) flags.set(key, { flags: {}, range_sources: {} });
    const e = flags.get(key);
    e.flags[f.flag] = (e.flags[f.flag] || 0) + 1;
    e.range_sources[f.source] = (e.range_sources[f.source] || 0) + 1;
  }
  return { flags, units };
}
const labFlags = async (db, batch) => (await labScan(db, batch)).flags;

// Most used unit first (ties by name); counts after the small-cell rule, never an exact count under 5.
const unitList = (m) => [...(m || [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAX_UNITS).map(([unit, n]) => ({ unit, n: n < MIN_CELL ? '<5' : n }));

// The shape /api/elements/labs and the lab_flags summary send: one entry per numeric code, with its flags (empty when not a lab) and its units.
function labEntries({ flags, units }) {
  const keys = [...flags.keys(), ...[...units.keys()].filter((k) => !flags.has(k))];
  return keys.map((k) => {
    const [system, code] = k.split('\n'), v = flags.get(k) || { flags: {}, range_sources: {} };
    return { resource: 'Observation', system, code, flags: v.flags, range_sources: v.range_sources, units: unitList(units.get(k)) };
  });
}

module.exports = { LOINC, SEED_NOTE, MIN_CELL, rowsSql, ageAt, flagOf, labFlags, labScan, labEntries, unitList };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.strictEqual(ageAt('2000-06-15', '2020-06-14'), 19);
  assert.deepStrictEqual(flagOf({ system: LOINC, code: '2951-2', unit: 'mmol/L', value_num: '150' }), { flag: 'high', source: 'demo default' });
  assert.throws(() => rowsSql('x;'), /Invalid batch/);
  assert.ok(!/json_content AS resource/.test(rowsSql('demo')), 'the whole resource is not selected');
  // units (N13): most used first, small counts hidden, blank and very long units left out
  const U = (code, unit) => ({ system: LOINC, code, unit, value_num: '1', resource: {} });
  const rows = [...Array(7).fill(0).map(() => U('2951-2', 'mmol/L')), U('2951-2', 'mg/dL'), U('2951-2', ' '), U('2951-2', null), U('2951-2', 'x'.repeat(41))];
  labScan({ query: async () => ({ rows }) }, 'demo').then((scan) => {
    assert.deepStrictEqual(labEntries(scan)[0].units, [{ unit: 'mmol/L', n: 7 }, { unit: 'mg/dL', n: '<5' }]);
  }).catch((e) => { console.error(e); process.exit(1); });
  console.log('cce-flags.js selftest: ok');
}
