// Row PF6 tests: stored batch summaries. Pure part always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/batch-summary.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSchema } = require('../schema');
const B = require('../batch-summary');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP batch-summary PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');
const H = (c) => c.repeat(64);

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'batch-summary.js'), '--selftest']).toString(), /selftest: ok/);
});

test('the table is one schema step, safe to repeat, and the server registers it', () => {
  const s = B.register(createSchema());
  assert.throws(() => B.register(s), /registered twice/);
  assert.ok(B.STATEMENTS.every((q) => /IF NOT EXISTS/.test(q)));
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'), /require\('\.\/batch-summary'\)\.register\(schema\)/);
});

test('db-readonly.sql gives the read-only role SELECT on batch_summary and no write right', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db-readonly.sql'), 'utf8').replace(/--.*$/gm, '');
  assert.match(sql, /GRANT SELECT ON public\.batch_summary TO pa_readonly/);
  assert.match(sql, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public\.batch_summary FROM pa_readonly/);
  assert.ok(!/GRANT\s+(ALL|INSERT|UPDATE|DELETE|TRUNCATE)\b/i.test(sql));
});

test('records are refused: only counts and labels are stored', async () => {
  const db = { query: async () => { throw new Error('must not reach the database'); } };
  for (const payload of [{ rows: [{ patient_id: 'p1' }] }, { fhir_resource_id: 'a' }, [{ json_content: {} }]]) {
    await assert.rejects(B.put(db, { batch: 'demo', kind: 'dictionary', hash: H('a'), payload }), /counts and labels only/);
  }
});

test('PostgreSQL: put replaces, get and fresh read, a changed hash is stale, the read-only role cannot write', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS batch_summary');   // throwaway database only
    const s = B.register(createSchema());
    await s.run(pool); await s.run(pool);                      // twice: safe to repeat
    assert.strictEqual(await B.get(pool, 'demo', 'dictionary'), null);
    const a = await B.put(pool, { batch: 'demo', kind: 'dictionary', hash: H('a'), payload: { elements: [{ code: 'x', count: 3 }], truncated: false } });
    assert.deepStrictEqual([a.batch, a.kind, a.dataset_hash], ['demo', 'dictionary', H('a')]);
    const row = await B.get(pool, 'demo', 'dictionary');
    assert.deepStrictEqual(row.payload, { elements: [{ code: 'x', count: 3 }], truncated: false });
    assert.ok(row.computed_at instanceof Date);
    assert.ok(await B.fresh(pool, 'demo', 'dictionary', H('a')));
    assert.strictEqual(await B.fresh(pool, 'demo', 'dictionary', H('b')), null);          // data changed: stale
    await B.put(pool, { batch: 'demo', kind: 'dictionary', hash: H('b'), payload: { elements: [] } });   // recalculated: replaces, one row
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM batch_summary')).rows[0].n, 1);
    assert.ok(await B.fresh(pool, 'demo', 'dictionary', H('b')));
    await B.put(pool, { batch: 'demo', kind: 'missingness', hash: H('b'), payload: [] });
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM batch_summary')).rows[0].n, 2);
    await assert.rejects(pool.query("INSERT INTO batch_summary (batch, kind, dataset_hash, payload) VALUES ('d', 'k', 'short', '{}')"), /check/i);   // hash shape enforced in the table too

    // the read-only role: run the grant block of db-readonly.sql, then read works and writes are refused
    const block = fs.readFileSync(path.join(__dirname, '..', 'db-readonly.sql'), 'utf8').match(/DO \$\$\nBEGIN\n  IF to_regclass\('public\.batch_summary'\)[\s\S]*?END \$\$;/)[0];
    await pool.query("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pa_readonly') THEN CREATE ROLE pa_readonly NOLOGIN; END IF; END $$");
    await pool.query('GRANT USAGE ON SCHEMA public TO pa_readonly');
    await pool.query(block);
    const c = await pool.connect();
    try {
      await c.query('SET ROLE pa_readonly');
      assert.ok(await B.fresh(c, 'demo', 'dictionary', H('b')));
      await assert.rejects(B.put(c, { batch: 'demo', kind: 'dictionary', hash: H('c'), payload: {} }), /permission denied/);
      await c.query('RESET ROLE');
    } finally { c.release(); }
  } finally {
    await pool.query('DROP TABLE IF EXISTS batch_summary');
    await pool.end();
  }
});

// Row PF7: dictionary and missingness calculated once per dataset hash.
function fakeBatch(state) {   // state.h: what the stored resources hash to; state.stored: the batch_summary rows; state.calc: data queries run
  const q = async (sql, p) => {
    if (/md5\(/.test(sql)) return { rows: [{ id: 'r1', h: state.h }] };
    if (/^INSERT INTO batch_summary/.test(sql)) { state.stored[`${p[0]}/${p[1]}`] = { batch: p[0], kind: p[1], dataset_hash: p[2], payload: JSON.parse(p[3]), computed_at: new Date(0) }; return { rows: [state.stored[`${p[0]}/${p[1]}`]] }; }
    if (/FROM batch_summary/.test(sql)) { const r = state.stored[`${p[0]}/${p[1]}`]; return { rows: r ? [r] : [] }; }
    state.calc.push(/GROUP BY resource, system, code/.test(sql) ? 'dictionary' : 'missingness');
    return { rows: /GROUP BY resource, system, code/.test(sql) ? [{ resource: 'Condition', system: 's', code: 'x', display: 'X', count: 2, patients: 1, time_kinds: [], precisions: [] }] : [{ resource: 'Condition', total: 2, no_time: 0, no_code: 0, numeric_values: 0, no_unit: 0 }] };
  };
  return { query: q };
}

test('PF7: refresh calculates once per hash, serves the stored summary after, recalculates when the hash differs', async () => {
  const state = { h: 'aa', stored: {}, calc: [] }, db = fakeBatch(state);
  const a = await B.refresh(db, db, 'demo');
  assert.deepStrictEqual(Object.keys(a.summaries), ['dictionary', 'missingness']);
  assert.deepStrictEqual([a.summaries.dictionary.cached, a.summaries.missingness.cached], [false, false]);
  assert.strictEqual(a.summaries.dictionary.payload.elements[0].code, 'x');
  assert.strictEqual(a.summaries.dictionary.payload.truncated, false);
  assert.strictEqual(a.summaries.missingness.payload.missingness[0].total, 2);
  assert.deepStrictEqual(state.calc, ['dictionary', 'missingness']);
  const b = await B.refresh(db, db, 'demo');
  assert.deepStrictEqual([b.summaries.dictionary.cached, b.summaries.missingness.cached, state.calc.length], [true, true, 2]);   // no new data query
  assert.strictEqual(b.hash, a.hash);
  state.h = 'bb';                                                                                                             // the data changed
  const c = await B.refresh(db, db, 'demo');
  assert.deepStrictEqual([c.summaries.dictionary.cached, state.calc.length, c.hash === a.hash], [false, 4, false]);
  assert.strictEqual(state.stored['demo/dictionary'].dataset_hash, c.hash);
  await assert.rejects(B.refresh(db, db, 'demo', ['lab_flags']), /not calculated here yet/);
});

test('PF7: PostgreSQL: stored parts equal the live queries; an imported change makes them recalculate', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const { ddlFor } = require('../fhir-tables');
  const { viewSql } = require('../cce');
  const { missingness } = require('../cce-quality');
  const { dictionarySql } = require('../elements-routes');
  const batch = `bsum_${process.pid}`;
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS batch_summary');
    await B.register(createSchema()).run(pool);
    for (const sql of ddlFor(batch)) await pool.query(sql);
    await pool.query(`INSERT INTO fhir_patient_${batch} (fhir_resource_id, patient_id, gender, birth_date) VALUES ('p1', 'p1', 'male', '1980-01-01')`);
    const cond = (code, onset) => JSON.stringify({ code: { coding: [{ system: 'urn:test', code, display: code }] }, onsetDateTime: onset });
    for (const [id, c] of [['c1', cond('x1', '2020-01-02')], ['c2', cond('x1', '2021')], ['c3', cond('y2', '2022-05-05')]]) {
      await pool.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, 'p1', $2)`, [id, c]);
    }
    await pool.query(viewSql(batch));
    const a = await B.refresh(pool, pool, batch);
    const liveDict = (await pool.query(dictionarySql(batch))).rows, liveMiss = await missingness(pool, batch);
    assert.deepStrictEqual(a.summaries.dictionary.payload.elements, JSON.parse(JSON.stringify(liveDict)));   // same values as the live query
    assert.deepStrictEqual(a.summaries.missingness.payload.missingness, liveMiss);
    assert.deepStrictEqual(a.summaries.dictionary.payload.elements.map((e) => [e.code, e.count]), [['x1', 2], ['y2', 1]]);
    assert.ok(!JSON.stringify(a.summaries).includes('"p1"'), 'no patient ids');
    const b = await B.refresh(pool, pool, batch);
    assert.deepStrictEqual([b.summaries.dictionary.cached, b.summaries.missingness.cached, b.hash], [true, true, a.hash]);
    await pool.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ('c4', 'p1', $1)`, [cond('y2', '2023-01-01')]);
    const c = await B.refresh(pool, pool, batch);
    assert.notStrictEqual(c.hash, a.hash);
    assert.deepStrictEqual([c.summaries.dictionary.cached, c.summaries.missingness.cached], [false, false]);
    assert.deepStrictEqual(c.summaries.dictionary.payload.elements.map((e) => [e.code, e.count]), [['x1', 2], ['y2', 2]]);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM batch_summary WHERE batch = $1', [batch])).rows[0].n, 2);   // replaced, not added
  } finally {
    await pool.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await pool.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await pool.query(`DROP TABLE ${r.tablename} CASCADE`);
    await pool.query('DROP TABLE IF EXISTS batch_summary');
    await pool.end();
  }
});
