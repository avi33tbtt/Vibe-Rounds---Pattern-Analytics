// Row B7 tests. The PostgreSQL one needs SMOKE_DATABASE_URL (a throwaway database). Run: node --test test/cce-quality.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { ddlFor } = require('../fhir-tables');
const { DEFS, mapResource, safeJson } = require('../fhir-map');
const { viewSql } = require('../cce');
const Q = require('../cce-quality');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP cce-quality: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cce-quality.js'), '--selftest']).toString(), /selftest: ok/);
});

test('counts match hand-computed values; the hash follows the stored data', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `ccequal_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  const subject = { reference: 'Patient/p1' };
  const code = { coding: [{ system: 'urn:test', code: 'c1' }] };
  const obs = (id, more) => ({ resourceType: 'Observation', id, subject, code, effectiveDateTime: '2020-01-01', ...more });
  const put = async (r) => {
    const [key, values] = mapResource(r, r.id, safeJson(r), batch);
    const d = DEFS[key];
    await db.query(`INSERT INTO ${d.tbl}_${batch} (${d.cols.join(', ')}) VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')})`, values);
  };
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    await db.query(viewSql(batch));
    await put(obs('o1', { valueQuantity: { value: 5, unit: 'mg' } }));
    await put(obs('o2', { valueQuantity: { value: 6 } }));                       // number without unit
    await put(obs('o3', { effectiveDateTime: 'unknown', code: { text: 'x' } }));  // no time, no code, no number
    await put({ resourceType: 'Condition', id: 'c1', subject, code });            // no time
    assert.deepStrictEqual(await Q.missingness(db, batch), [
      { resource: 'Condition', total: 1, no_time: 1, no_code: 0, numeric_values: 0, no_unit: 0 },
      { resource: 'Observation', total: 3, no_time: 1, no_code: 1, numeric_values: 2, no_unit: 1 }
    ]);
    const before = await Q.datasetVersion(db, batch);
    assert.deepStrictEqual([before.counts.fhir_observation, before.counts.fhir_diagnosis, before.counts.fhir_patient], [3, 1, 0]);
    await db.query(`UPDATE fhir_observation_${batch} SET imported_at = NOW()`);
    assert.strictEqual((await Q.datasetVersion(db, batch)).hash, before.hash);
    await db.query(`UPDATE fhir_observation_${batch} SET json_content = jsonb_set(json_content, '{status}', '"amended"') WHERE fhir_resource_id = 'o1'`);
    assert.notStrictEqual((await Q.datasetVersion(db, batch)).hash, before.hash);
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    for (const t of Q.TABLES) await db.query(`DROP TABLE IF EXISTS ${t}_${batch}`);
    await db.end();
  }
});
