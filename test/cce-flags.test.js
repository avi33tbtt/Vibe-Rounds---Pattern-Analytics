// Row B9 tests: lab flags. The PostgreSQL test needs SMOKE_DATABASE_URL (throwaway database).
// Run: node --test test/cce-flags.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { flagOf, labFlags, LOINC } = require('../cce-flags');
const { ddlFor } = require('../fhir-tables');
const { viewSql } = require('../cce');

const hb = (over, resource = {}) => flagOf({ system: LOINC, code: '718-7', unit: 'g/dL', value_num: 12.5, t: '2020-01-01', gender: 'male', birth_date: '1980-01-01', resource, ...over });

test('demo range by sex; the lab range and flag come first; vitals and non-LOINC codes', () => {
  assert.deepStrictEqual(hb({}), { flag: 'low', source: 'demo default' });          // men 13.5 to 17.5
  assert.deepStrictEqual(hb({ gender: 'female' }), { flag: 'normal', source: 'demo default' });   // women 12.0 to 15.5
  assert.deepStrictEqual(hb({}, { referenceRange: [{ low: { value: 12, unit: 'g/dL' } }] }), { flag: 'normal', source: 'source range' });
  assert.deepStrictEqual(hb({}, { interpretation: [{ coding: [{ code: 'H' }] }] }), { flag: 'high', source: 'source flag' });
  assert.deepStrictEqual(hb({ system: 'urn:local' }), { flag: 'not judged', source: 'no range' });
  assert.deepStrictEqual(hb({ unit: 'g/L' }), { flag: 'not judged', source: 'no range' });
  assert.strictEqual(hb({}, { category: [{ coding: [{ code: 'vital-signs' }] }] }), null);
});

const url = process.env.SMOKE_DATABASE_URL;
test('counts per code on PostgreSQL, joined to the patient', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `flagtest_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    await db.query(`INSERT INTO fhir_patient_${batch} (fhir_resource_id, patient_id, gender, birth_date) VALUES ('p1', 'p1', 'male', '1980-01-01')`);
    for (const [id, value] of [['o1', 12.5], ['o2', 15]]) {
      const res = { code: { coding: [{ system: LOINC, code: '718-7' }] }, valueQuantity: { value, unit: 'g/dL' }, effectiveDateTime: '2020-01-01' };
      await db.query(`INSERT INTO fhir_observation_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, 'p1', $2)`, [id, JSON.stringify(res)]);
    }
    await db.query(viewSql(batch));
    assert.deepStrictEqual((await labFlags(db, batch)).get(`${LOINC}\n718-7`), { flags: { low: 1, normal: 1 }, range_sources: { 'demo default': 2 } });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});

// Row PF2: the slimmed query must give the same flags as the old one that selected the whole resource.
const LEGACY_SQL = (b) => `SELECT c.system, c.code, c.unit, c.value_num, c.t, p.gender, p.birth_date::text AS birth_date, o.json_content AS resource
FROM cce_${b} c JOIN fhir_observation_${b} o ON o.fhir_resource_id = c.source_ref LEFT JOIN fhir_patient_${b} p ON p.patient_id = c.patient
WHERE c.resource = 'Observation' AND c.value_num IS NOT NULL`;

test('slim lab query: same flags as the whole-resource query, and unused fields stay in the database', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const { rowsSql } = require('../cce-flags');
  const batch = `flagslim_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    await db.query(`INSERT INTO fhir_patient_${batch} (fhir_resource_id, patient_id, gender, birth_date) VALUES ('p1', 'p1', 'male', '1980-01-01'), ('p2', 'p2', 'female', '1950-05-05')`);
    const q = (code, value, unit, more) => ({ code: { coding: [{ system: LOINC, code }] }, valueQuantity: { value, unit }, effectiveDateTime: '2020-01-01', note: [{ text: 'x'.repeat(2000) }], ...more });
    const rng = (low, high, more) => [{ low: { value: low, unit: 'mmol/L' }, high: { value: high, unit: 'mmol/L' }, ...more }];
    const cases = [
      q('718-7', 12.5, 'g/dL'),                                                                                   // demo default range
      q('2951-2', 150, 'mmol/L', { referenceRange: rng(135, 145) }),                                               // range on the result
      q('2951-2', 140, 'mmol/L', { referenceRange: rng(135, 145, { age: { low: { value: 0 }, high: { value: 17 } } }) }),   // age-limited range is not applied
      q('2823-3', 5, 'mmol/L', { interpretation: [{ coding: [{ code: 'H' }] }] }),                                   // coded flag
      q('8480-6', 120, 'mm[Hg]', { category: [{ coding: [{ code: 'vital-signs' }] }] }),                             // vital sign: not a lab
      q('85354-9', 1, '1', { component: [                                                                          // panel: each component its own range and flag
        { code: { coding: [{ system: LOINC, code: '2951-2' }] }, valueQuantity: { value: 150, unit: 'mmol/L' }, referenceRange: rng(135, 145), interpretation: [{ coding: [{ code: 'H' }] }] },
        { code: { coding: [{ system: LOINC, code: '2823-3' }] }, valueQuantity: { value: 4, unit: 'mmol/L' } }] }),
      q('2951-2', 130, 'mmol/L', { component: { code: { coding: [{ system: LOINC, code: '2951-2' }] }, referenceRange: rng(120, 125) } }),   // a lone component object
      q('2951-2', 130, 'mmol/L', { component: [{ code: { coding: [{ system: LOINC, code: 'other' }] }, referenceRange: rng(1, 2) }] })          // component for another code: ignored
    ];
    for (const [i, res] of cases.entries()) {
      await db.query(`INSERT INTO fhir_observation_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, $2, $3)`, [`o${i}`, i % 2 ? 'p2' : 'p1', JSON.stringify(res)]);
    }
    await db.query(viewSql(batch));
    const slim = await labFlags(db, batch);
    const legacy = await labFlags({ query: (sql) => db.query(LEGACY_SQL(batch)) }, batch);
    assert.ok(slim.size > 0);
    assert.deepStrictEqual([...slim.entries()].sort(), [...legacy.entries()].sort());
    const rows = (await db.query(rowsSql(batch))).rows, old = (await db.query(LEGACY_SQL(batch))).rows;
    assert.strictEqual(rows.length, old.length);
    assert.ok(rows.every((r) => !('note' in r.resource) && !('valueQuantity' in r.resource)), 'unused fields are not sent');
    assert.ok(JSON.stringify(rows).length < JSON.stringify(old).length / 3, 'far fewer bytes leave the database');
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});
