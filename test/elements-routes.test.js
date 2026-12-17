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
    assert.strictEqual((await get('/api/elements?batch=x%3Bdrop')).status, 400);
    assert.strictEqual((await get('/api/elements?batch=a&batch=b')).status, 400);
    assert.strictEqual(seen.length, 0);
    assert.strictEqual((await get('/api/elements?batch=other')).status, 404);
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
      const r = (await get(`/api/elements?batch=${batch}`)).json;
      const [e] = r.elements;
      assert.deepStrictEqual([r.elements.length, e.resource, e.system, e.code, e.display, e.count, e.patients, r.truncated],
        [1, 'Condition', 'urn:test', 'x1', 'Test item', 3, 2, false]);
      assert.strictEqual(e.time_kinds.length, 1);
      assert.deepStrictEqual(e.precisions.sort(), ['day', 'year']);
      assert.deepStrictEqual([r.missingness[0].total, r.missingness[0].no_time], [3, 1]);
      assert.ok(!JSON.stringify(r).includes('"p1"'), 'no patient ids');
    });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});
