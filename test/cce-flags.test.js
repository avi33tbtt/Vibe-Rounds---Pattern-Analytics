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
