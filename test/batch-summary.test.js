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
