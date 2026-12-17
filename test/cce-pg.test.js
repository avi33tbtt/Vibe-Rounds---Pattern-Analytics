// Row B5e: cce_<batch> on PostgreSQL, built from the fixtures, checked against timeOf.
// Needs SMOKE_DATABASE_URL (a throwaway database). Run: node --test test/cce-pg.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { FHIR_TABLES, ORG_TABLE, ddlFor } = require('../fhir-tables');
const { DEFS, mapResource, safeJson } = require('../fhir-map');
const { timeOf } = require('../cce-time');
const { COLUMNS, viewSql } = require('../cce');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP cce-pg: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

const TYPES = ['Condition', 'Observation', 'Encounter', 'MedicationRequest', 'MedicationStatement',
  'Procedure', 'Immunization', 'AllergyIntolerance'];
const dir = path.join(__dirname, 'fixtures', 'bundles');
const resources = fs.readdirSync(dir).flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).entry.map((e) => e.resource));
// One synthetic resource for each row B6 type, so none depends on what the fixtures happen to hold.
const who = { reference: 'urn:uuid:p-extra' };
const code = { coding: [{ system: 'urn:test', code: 'x1', display: 'Test item' }] };
resources.push(
  { resourceType: 'MedicationRequest', id: 'x-mr', subject: who, medicationCodeableConcept: code, authoredOn: '2020-01-02' },
  { resourceType: 'MedicationStatement', id: 'x-ms', subject: who, medicationCodeableConcept: code, effectivePeriod: { start: '2020-02', end: '2020-03' } },
  { resourceType: 'Procedure', id: 'x-pr', subject: who, code, performedDateTime: '2020-03-04T10:00:00+05:45' },
  { resourceType: 'Immunization', id: 'x-im', patient: who, vaccineCode: code, occurrenceDateTime: '2020' },
  { resourceType: 'AllergyIntolerance', id: 'x-al', patient: who, code, onsetDateTime: 'unknown' });

test('cce_<batch> has one row per clinical resource and component, with the times timeOf gives', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `ccetest_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    for (const r of resources) {
      const m = mapResource(r, r.id, safeJson(r), batch);
      if (!m) continue;
      const [key, values] = m;
      const d = DEFS[key];
      await db.query(`INSERT INTO ${d.tbl}_${batch} (${d.cols.join(', ')}) VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')})`, values);
    }
    await db.query(viewSql(batch));
    await db.query(viewSql(batch));   // replacing an existing view works
    const res = await db.query(`SELECT * FROM cce_${batch}`);
    assert.deepStrictEqual(res.fields.map((f) => f.name), [...COLUMNS]);
    const wanted = resources.filter((r) => TYPES.includes(r.resourceType));
    assert.ok(wanted.length > 0);
    const parts = wanted.flatMap((r) => (r.component || []).map((c) => ({ r, c })));
    assert.ok(parts.length > 0);
    assert.strictEqual(res.rows.length, wanted.length + parts.length);
    for (const { r, c } of parts) {
      const code = c.code.coding[0].code;
      const row = res.rows.find((x) => x.source_ref === r.id && x.code === code);
      assert.ok(row, `${r.id} ${code}`);
      assert.deepStrictEqual([Number(row.value_num), row.unit, row.t], [c.valueQuantity.value, c.valueQuantity.unit, timeOf(r).t], r.id);
    }
    for (const r of wanted) {
      const row = res.rows.find((x) => x.resource === r.resourceType && x.source_ref === r.id && !(r.component || []).some((c) => c.code.coding[0].code === x.code));
      assert.ok(row, r.id);
      const t = timeOf(r);
      assert.deepStrictEqual([row.t, row.t_kind, row.t_precision, row.t_end], [t.t, t.t_kind, t.t_precision, t.t_end], r.id);
      assert.strictEqual(row.patient, (r.subject || r.patient).reference.replace(/^(urn:uuid:|Patient\/)/, ''), r.id);
      if (r.id.startsWith('x-')) assert.deepStrictEqual([row.system, row.code, row.display], ['urn:test', 'x1', 'Test item'], r.id);
      const q = r.valueQuantity;
      assert.strictEqual(row.value_num === null ? null : Number(row.value_num), q && typeof q.value === 'number' ? q.value : null, r.id);
    }
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    for (const t of [...FHIR_TABLES.map((x) => x.tbl), ORG_TABLE]) await db.query(`DROP TABLE IF EXISTS ${t}_${batch}`);
    await db.end();
  }
});
