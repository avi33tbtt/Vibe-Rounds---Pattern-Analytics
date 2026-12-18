// Row B8b tests: element dictionary routes. The PostgreSQL test needs SMOKE_DATABASE_URL (throwaway database).
// Run: node --test test/elements-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');
const { ddlFor } = require('../fhir-tables');
const { viewSql } = require('../cce');

const quiet = { log() {}, warn() {}, error() {} };
const auditStore = { async init() {}, async append() {} };
const url = process.env.SMOKE_DATABASE_URL;

async function withApp(db, fn, env = { AUTH_DISABLED: 'true' }) {
  const app = createApp({ env, auditStore, logger: quiet });
  app.locals.readonly = db;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const get = async (p) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`); return { status: r.status, json: await r.json() }; };
  try { await fn(get); } finally { srv.close(); }
}

test('signed out is refused; no database is 503; a bad or unknown batch never reaches SQL text', async () => {
  const seen = [];
  const db = { query: async (sql) => { seen.push(sql); return { rows: [{ batch: 'demo' }] }; } };
  await withApp(db, async (get) => assert.strictEqual((await get('/api/elements?batch=demo')).status, 401), {});
  await withApp(null, async (get) => assert.strictEqual((await get('/api/elements/batches')).status, 503));
  await withApp(db, async (get) => {
    assert.strictEqual((await get('/api/elements?batch=x%3Bdrop&parts=dictionary')).status, 400);
    assert.strictEqual((await get('/api/elements?batch=a&batch=b&parts=dictionary')).status, 400);
    assert.strictEqual(seen.length, 0);
    assert.strictEqual((await get('/api/elements?batch=other&parts=dictionary')).status, 404);
    assert.ok(!seen.join().includes('cce_other'));
  });
});

test('dictionary counts, time kinds, precision and missingness on PostgreSQL', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `elemtest_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    const code = { code: { coding: [{ system: 'urn:test', code: 'x1', display: 'Test item' }] } };
    for (const [id, patient, onset] of [['c1', 'p1', '2020-01-02'], ['c2', 'p1', '2021'], ['c3', 'p2', null]]) {
      await db.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, $2, $3)`,
        [id, patient, JSON.stringify({ ...code, ...(onset && { onsetDateTime: onset }) })]);
    }
    await db.query(viewSql(batch));
    await withApp(db, async (get) => {
      assert.ok((await get('/api/elements/batches')).json.batches.includes(batch));
      const r = (await get(`/api/elements?batch=${batch}&parts=dictionary`)).json;
      const mr = (await get(`/api/elements/missingness?batch=${batch}`)).json;
      const [e] = r.elements;
      assert.deepStrictEqual([r.elements.length, e.resource, e.system, e.code, e.display, e.count, e.patients, r.truncated],
        [1, 'Condition', 'urn:test', 'x1', 'Test item', 3, 2, false]);
      assert.strictEqual(e.time_kinds.length, 1);
      assert.deepStrictEqual(e.precisions.sort(), ['day', 'year']);
      assert.deepStrictEqual([mr.missingness[0].total, mr.missingness[0].no_time], [3, 1]);
      assert.ok(!JSON.stringify(r).includes('"p1"'), 'no patient ids');
    });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});

// Row PF3: the answer in parts.
const LOINC = 'http://loinc.org';
test('parts: dictionary alone sends one data query; labs and missingness are their own routes; bad input never reaches SQL', async () => {
  const seen = [];
  const db = { query: async (sql) => { seen.push(sql); return /pg_class/.test(sql) ? { rows: [{ batch: 'demo' }] } : { rows: [] }; } };
  await withApp(db, async (get) => assert.strictEqual((await get('/api/elements/labs?batch=demo')).status, 401), {});
  await withApp(db, async (get) => assert.strictEqual((await get('/api/elements/missingness?batch=demo')).status, 401), {});
  await withApp(db, async (get) => {
    const r = await get('/api/elements?batch=demo&parts=dictionary');
    assert.deepStrictEqual([r.status, r.json.parts, r.json.elements, r.json.truncated, 'missingness' in r.json, 'demo_range_note' in r.json], [200, ['dictionary'], [], false, false, false]);
    assert.strictEqual(seen.filter((s) => !/pg_class/.test(s)).length, 1, 'only the dictionary query');
    seen.length = 0;
    assert.strictEqual((await get('/api/elements?batch=demo&parts=labs')).json.code, 'BAD_PARTS');
    assert.strictEqual((await get('/api/elements?batch=demo&parts=dictionary&parts=labs')).json.code, 'BAD_PARTS');
    for (const p of ['labs', 'missingness']) {
      assert.strictEqual((await get(`/api/elements/${p}?batch=x%3Bdrop`)).json.code, 'BAD_BATCH');
      assert.strictEqual((await get(`/api/elements/${p}?batch=other`)).status, 404);
    }
    assert.ok(seen.every((s) => /pg_class/.test(s)) && !seen.join().includes('cce_other'));
    seen.length = 0;
    const l = (await get('/api/elements/labs?batch=demo')).json, m = (await get('/api/elements/missingness?batch=demo')).json;
    assert.deepStrictEqual([l.success, l.labs, typeof l.demo_range_note, m.success, m.missingness], [true, [], 'string', true, []]);
    // PF5c: parts is required; there is no whole answer any more, and a bad request never reaches SQL
    seen.length = 0;
    for (const q of ['', '&parts=', '&parts=labs']) {
      const r = await get(`/api/elements?batch=demo${q}`);
      assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_PARTS'], q);
    }
    assert.strictEqual(seen.length, 0);
  });
});

test('the parts carry the right values on PostgreSQL', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `elemparts_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    await db.query(`INSERT INTO fhir_patient_${batch} (fhir_resource_id, patient_id, gender, birth_date) VALUES ('p1', 'p1', 'male', '1980-01-01')`);
    const obs = (code, value, unit) => ({ code: { coding: [{ system: LOINC, code, display: code }] }, valueQuantity: { value, unit }, effectiveDateTime: '2020-01-01' });
    for (const [id, res] of [['o1', obs('718-7', 12.5, 'g/dL')], ['o2', obs('718-7', 20, 'g/dL')], ['o3', obs('2951-2', 150, 'mmol/L')]]) {
      await db.query(`INSERT INTO fhir_observation_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, 'p1', $2)`, [id, JSON.stringify(res)]);
    }
    await db.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ('c1', 'p1', $1)`, [JSON.stringify({ code: { coding: [{ system: 'urn:test', code: 'x1' }] }, onsetDateTime: '2020-01-02' })]);
    await db.query(viewSql(batch));
    await withApp(db, async (get) => {
      const d = (await get(`/api/elements?batch=${batch}&parts=dictionary`)).json;
      const l = (await get(`/api/elements/labs?batch=${batch}`)).json, m = (await get(`/api/elements/missingness?batch=${batch}`)).json;
      // PF5c: check the values of each part, not a whole answer
      const byCode = Object.fromEntries(d.elements.map((e) => [e.code, e]));
      assert.deepStrictEqual(Object.keys(byCode).sort(), ['2951-2', '718-7', 'x1']);
      assert.deepStrictEqual([byCode['718-7'].resource, byCode['718-7'].count, byCode['718-7'].patients], ['Observation', 2, 1]);
      assert.deepStrictEqual([byCode.x1.resource, byCode.x1.count], ['Condition', 1]);
      assert.ok(!('flags' in byCode['718-7']), 'the dictionary part carries no lab flags');
      assert.deepStrictEqual(l.labs.map((x) => x.code).sort(), ['2951-2', '718-7']);
      assert.strictEqual(l.labs.find((x) => x.code === '718-7').flags && Object.values(l.labs.find((x) => x.code === '718-7').flags).reduce((a, b) => a + b, 0), 2);
      assert.ok(l.labs.every((x) => x.flags && x.range_sources));
      const tot = Object.fromEntries(m.missingness.map((x) => [x.resource, x.total]));
      assert.deepStrictEqual([tot.Observation, tot.Condition], [3, 1]);
      assert.ok(!JSON.stringify([d, l, m]).includes('"p1"'), 'no patient ids');
    });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});
