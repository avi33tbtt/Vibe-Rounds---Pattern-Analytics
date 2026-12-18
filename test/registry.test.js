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

const defN = (n) => ({ steps: [el('A'), el('B')], window: 100 + n });   // a different window is a different definition, so a different hash
const noKind = (more) => { const c = cand(more); delete c.kind; return c; };

test('PostgreSQL D2b: a changed definition is the next version; current_version rises; evidence follows the version', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const first = await saveDraft(pool, cand(), 'avi');
    const v2 = await saveDraft(pool, noKind({ pattern_id: first.id, title: 'wider window', definition: defN(1) }), 'sita');
    const v3 = await saveDraft(pool, noKind({ pattern_id: first.id, title: 'wider still', definition: defN(2) }), 'avi');
    assert.deepStrictEqual([v2.id, v2.version, v3.version], [first.id, 2, 3]);
    assert.notStrictEqual(v2.hash, first.hash);
    const p = (await pool.query('SELECT created_by, kind, current_version FROM pa_pattern')).rows;
    assert.deepStrictEqual(p, [{ created_by: 'avi', kind: 'hypothesis', current_version: 3 }]);       // identity unchanged, only current_version moved
    const v = (await pool.query('SELECT version, title, created_by, definition_hash FROM pa_pattern_version ORDER BY version')).rows;
    assert.deepStrictEqual(v.map((x) => [x.version, x.title, x.created_by]), [[1, 'A then B', 'avi'], [2, 'wider window', 'sita'], [3, 'wider still', 'avi']]);
    assert.strictEqual(new Set(v.map((x) => x.definition_hash)).size, 3);
    const e = (await pool.query('SELECT version FROM pa_evidence ORDER BY version')).rows.map((x) => x.version);
    assert.deepStrictEqual(e, [1, 2, 3]);
    // the old versions are untouched
    assert.strictEqual((await pool.query('SELECT definition FROM pa_pattern_version WHERE version = 1')).rows[0].definition.window, 100);
  } finally { await pool.end(); }
});

test('PostgreSQL D2b: unknown pattern, same definition, and a failing save leave the pattern as it was; parallel saves get different versions', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const first = await saveDraft(pool, cand(), 'avi');
    await assert.rejects(saveDraft(pool, noKind({ pattern_id: 'PAT-000099', definition: defN(1) }), 'avi'), /does not exist/);
    // jsonb refuses \u0000: fails at the evidence insert, after the version row and the current_version change; both must roll back
    await assert.rejects(saveDraft(pool, noKind({ pattern_id: first.id, definition: defN(1), evidence: { stats: { s: 'a\u0000b' }, stat_status: 'ok' } }), 'avi'), /unicode|\\u0000/i);
    assert.strictEqual((await pool.query('SELECT current_version FROM pa_pattern')).rows[0].current_version, 1);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_pattern_version')).rows[0].n, 1);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_evidence')).rows[0].n, 1);
    const both = await Promise.all([1, 2, 3].map((n) => saveDraft(pool, noKind({ pattern_id: first.id, title: `p${n}`, definition: defN(n) }), 'avi')));
    assert.deepStrictEqual(both.map((x) => x.version).sort(), [2, 3, 4]);
    assert.strictEqual((await pool.query('SELECT current_version FROM pa_pattern')).rows[0].current_version, 4);
  } finally { await pool.end(); }
});

test('PostgreSQL D2c: the same definition adds evidence only, to the version that has it; never a version, never a changed row', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const first = await saveDraft(pool, cand(), 'avi');
    const v2 = await saveDraft(pool, noKind({ pattern_id: first.id, title: 'wider', definition: defN(1) }), 'avi');
    // same definition as version 1 (steps written in another key order), saved again under a different title: evidence only, for version 1
    const again = await saveDraft(pool, noKind({ pattern_id: first.id, title: 'ignored new title', definition: { window: 100, steps: [el('A'), el('B')] }, evidence: { run_id: 8, stats: { a: 31, b: 9 }, stat_status: 'ok' } }), 'sita');
    assert.deepStrictEqual([again.id, again.version, again.new_version, again.hash], [first.id, 1, false, first.hash]);
    assert.strictEqual((await pool.query('SELECT current_version FROM pa_pattern')).rows[0].current_version, 2);                 // not moved back, not raised
    const v = (await pool.query('SELECT version, title, created_by FROM pa_pattern_version ORDER BY version')).rows;
    assert.deepStrictEqual(v, [{ version: 1, title: 'A then B', created_by: 'avi' }, { version: 2, title: 'wider', created_by: 'avi' }]);
    const e = (await pool.query('SELECT version, run_id, stats FROM pa_evidence ORDER BY id')).rows;
    assert.deepStrictEqual(e.map((x) => [x.version, x.run_id]), [[1, '7'], [2, '7'], [1, '8']]);                                // earlier evidence kept; the new run sits beside it
    assert.deepStrictEqual(e[2].stats, { a: 31, b: 9 });
    assert.strictEqual(v2.new_version, true);
    // the same definition on the current version too
    const cur = await saveDraft(pool, noKind({ pattern_id: first.id, definition: defN(1) }), 'avi');
    assert.deepStrictEqual([cur.version, cur.new_version], [2, false]);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_pattern_version')).rows[0].n, 2);
    // a failing evidence insert still stores nothing
    await assert.rejects(saveDraft(pool, noKind({ pattern_id: first.id, evidence: { stats: { s: 'a\u0000b' }, stat_status: 'ok' } }), 'avi'), /unicode|\\u0000/i);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_evidence')).rows[0].n, 4);
  } finally { await pool.end(); }
});
