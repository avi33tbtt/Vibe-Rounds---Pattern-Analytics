// Row M2 tests: the CS2 fields of cce_<batch> on PostgreSQL. Needs SMOKE_DATABASE_URL (throwaway database).
// Run: node --test test/cce-fields.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { ddlFor } = require('../fhir-tables');
const { viewSql } = require('../cce');

const url = process.env.SMOKE_DATABASE_URL;
const code = { coding: [{ system: 'urn:test', code: 'x1' }] };

test('family, path, status, recorded time, source range and quality flags', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `fieldtest_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  const put = (table, id, patient, res) => db.query(`INSERT INTO ${table}_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, $2, $3)`, [id, patient, JSON.stringify(res)]);
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    await put('fhir_diagnosis', 'c1', 'p1', { code, clinicalStatus: { coding: [{ code: 'resolved' }] }, onsetDateTime: '2020', recordedDate: '2021-02-03' });
    await put('fhir_observation', 'o1', 'p1', { code, status: 'final', effectiveDateTime: '2020-01-02', valueQuantity: { value: 7, unit: '%' },
      referenceRange: [{ low: { value: 4, unit: '%' }, high: { value: 5.6 } }], interpretation: [{ coding: [{ code: 'H' }] }] });
    await put('fhir_observation', 'o2', 'unknown', { status: 'entered-in-error', valueQuantity: { value: 1 }, referenceRange: [{ age: {}, high: { value: 2 } }] });
    await db.query(viewSql(batch));
    const rows = (await db.query(`SELECT * FROM cce_${batch} ORDER BY source_ref`)).rows;
    const pick = (r, keys) => keys.map((k) => r[k]);
    assert.deepStrictEqual(pick(rows[0], ['family', 'path', 'status', 't', 'recorded', 'quality']),
      ['condition', 'Condition.code', 'resolved', '2020-01-01', '2021-02-03', ['coarse_time']]);
    assert.deepStrictEqual(pick(rows[1], ['status', 'ref_low', 'ref_high', 'ref_unit', 'source_flag', 'recorded', 'quality']),
      ['final', '4', '5.6', '%', 'H', null, []]);
    assert.deepStrictEqual(rows[2].quality, ['no_patient', 'no_code', 'no_system', 'no_time', 'no_unit', 'entered_in_error']);
    assert.strictEqual(rows[2].ref_high, null, 'an age-limited range is not taken');
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});
