// Rows D2a to D2c tests: saving candidates to the registry. Pure part always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/registry.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSchema } = require('../schema');
const { register } = require('../registry-schema');
const { saveDraft } = require('../registry');
const { hypothesisHash } = require('../cascade-def');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP registry PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

const S = 'http://snomed.info/sct', el = (code) => ({ system: S, code });
const DEF = { steps: [el('A'), el('B')], window: 100 };
const cand = (more) => ({ kind: 'hypothesis', title: 'A then B', definition: DEF, evidence: { run_id: 7, stats: { a: 30, b: 10 }, stat_status: 'ok', missingness: { undated: 8 }, time_summary: { median: 315 }, sample_refs: ['Condition/c1'] }, ...more });

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'registry.js'), '--selftest']).toString(), /selftest: ok/);
});

async function fresh() {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  await pool.query('DROP TABLE IF EXISTS pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');   // throwaway database only
  await register(createSchema()).run(pool);
  return pool;
}

test('PostgreSQL D2a: a new candidate becomes PAT-000001 version 1 with its hash and evidence; the next gets PAT-000002', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const r = await saveDraft(pool, cand(), 'avi');
    assert.deepStrictEqual([r.id, r.version, r.hash], ['PAT-000001', 1, hypothesisHash(DEF)]);
    const p = (await pool.query('SELECT * FROM pa_pattern')).rows[0], v = (await pool.query('SELECT * FROM pa_pattern_version')).rows[0], e = (await pool.query('SELECT * FROM pa_evidence')).rows[0];
    assert.deepStrictEqual([p.created_by, p.kind, p.current_version], ['avi', 'hypothesis', 1]);
    assert.deepStrictEqual([v.pattern_id, v.version, v.definition_hash, v.title, v.created_by], ['PAT-000001', 1, r.hash, 'A then B', 'avi']);
    assert.strictEqual(v.definition.window, 100); assert.strictEqual(v.definition.kind, 'sequence');
    assert.deepStrictEqual([String(e.id), e.run_id, e.pattern_id, e.version, e.stat_status], [r.evidence_id, '7', 'PAT-000001', 1, 'ok']);
    assert.deepStrictEqual([e.stats, e.missingness, e.time_summary, e.sample_refs], [{ a: 30, b: 10 }, { undated: 8 }, { median: 315 }, ['Condition/c1']]);
    const r2 = await saveDraft(pool, cand({ title: 'second', definition: { steps: [el('B'), el('A')], window: 100 }, evidence: { stats: {}, stat_status: 'insufficient_data' } }), 'avi');
    assert.strictEqual(r2.id, 'PAT-000002');
    assert.strictEqual((await pool.query('SELECT run_id, missingness FROM pa_evidence WHERE pattern_id = $1', ['PAT-000002'])).rows[0].run_id, null);
  } finally { await pool.end(); }
});

test('PostgreSQL D2a: a failure leaves nothing behind (no pattern, version or evidence)', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    await assert.rejects(saveDraft(pool, cand({ evidence: { stats: {}, stat_status: 'ok', run_id: 1e300 } }), 'avi'), /run_id/);                           // rejected before any SQL
    // jsonb refuses \u0000, so this fails at the third insert, after the pattern and its version were inserted: the transaction must roll both back
    await assert.rejects(saveDraft(pool, cand({ evidence: { stats: { s: 'a\u0000b' }, stat_status: 'ok' } }), 'avi'), /unicode|\\u0000/i);
    for (const t of ['pa_pattern', 'pa_pattern_version', 'pa_evidence']) assert.strictEqual((await pool.query(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n, 0, t);
    assert.strictEqual((await saveDraft(pool, cand(), 'avi')).version, 1);                                                                                   // and the pool still works
  } finally { await pool.end(); }
});
