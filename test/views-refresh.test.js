// Row PERF1 tests: the element views are re-created at start. The PostgreSQL test needs SMOKE_DATABASE_URL (throwaway database).
// Run: node --test test/views-refresh.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { refreshViews } = require('../server');
const { ddlFor } = require('../fhir-tables');
const { viewSql } = require('../cce');

const url = process.env.SMOKE_DATABASE_URL;

test('every stored batch gets the current view; a bad name is skipped and one failure does not stop the rest', async () => {
  const ran = [], warned = [];
  const pool = { query: async (sql) => {
    if (/pg_class/.test(sql)) return { rows: [{ batch: 'one' }, { batch: 'bad;drop' }, { batch: 'two' }, { batch: 'three' }] };
    ran.push(sql);
    if (sql.includes('cce_two ')) { const e = new Error('record values'); e.code = '42P01'; throw e; }
    return { rows: [] };
  } };
  const r = await refreshViews(pool, { logger: { log() {}, warn: (...a) => warned.push(a.join(' ')) } });
  assert.deepStrictEqual(r, { done: 2, failed: 1 });
  assert.deepStrictEqual(ran.map((q) => q.match(/VIEW (cce_\w+)/)[1]), ['cce_one', 'cce_two', 'cce_three']);
  assert.ok(ran.every((q) => q === viewSql(q.match(/VIEW cce_(\w+)/)[1])), 'the text is the current definition');
  assert.ok(warned.length === 1 && !/record values/.test(warned[0]), 'only the error code is logged');
});

test('no batches means no work and no log line', async () => {
  const logged = [];
  const r = await refreshViews({ query: async () => ({ rows: [] }) }, { logger: { log: (m) => logged.push(m), warn() {} } });
  assert.deepStrictEqual([r, logged], [{ done: 0, failed: 0 }, []]);
});

test('an old view is replaced by the current one, with the same rows', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `refresh_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    await db.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ('c1', 'p1', $1)`,
      [JSON.stringify({ code: { coding: [{ system: 'urn:test', code: 'x1' }] }, onsetDateTime: '2020-03-04' })]);
    await db.query(viewSql(batch).replace(/ OFFSET 0\)/g, ')'));   // the definition from before PERF1
    const old = async () => (await db.query('SELECT pg_get_viewdef($1::regclass) AS d', [`cce_${batch}`])).rows[0].d;
    assert.ok(!/OFFSET 0/.test(await old()));
    const before = (await db.query(`SELECT t, t_precision FROM cce_${batch}`)).rows;
    assert.deepStrictEqual(await refreshViews(db, { logger: { log() {}, warn() {} } }), { done: (await db.query(`SELECT count(*)::int AS n FROM pg_views WHERE viewname LIKE 'cce\\_%'`)).rows[0].n, failed: 0 });
    assert.ok(/OFFSET 0/.test(await old()));
    assert.deepStrictEqual((await db.query(`SELECT t, t_precision FROM cce_${batch}`)).rows, before);
    assert.deepStrictEqual(before, [{ t: '2020-03-04', t_precision: 'day' }]);
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    for (const t of ['fhir_patient', 'fhir_diagnosis', 'fhir_observation', 'fhir_allergy', 'fhir_encounter', 'fhir_immunization', 'fhir_medication', 'fhir_organization', 'fhir_procedure']) await db.query(`DROP TABLE IF EXISTS ${t}_${batch}`);
    await db.end();
  }
});
