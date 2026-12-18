// Row C11a tests: the pa_run table (insert at start, one finishing update, no delete) and the evidence foreign key. Pure part always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/run-schema.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSchema } = require('../schema');
const R = require('../run-schema');
const Reg = require('../registry-schema');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP run-schema PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'run-schema.js'), '--selftest']).toString(), /selftest: ok/);
});

test('registers as one step after the registry, once; every statement passes the schema safety check', () => {
  const s = R.register(Reg.register(createSchema()));
  assert.throws(() => R.register(s), /twice/);
  assert.ok(R.STATEMENTS.every((q) => typeof q === 'string') && Object.isFrozen(R.STATEMENTS));
});

const INS = "INSERT INTO pa_run (kind, batches, dataset_version, algorithm, algo_version, params, run_by) VALUES ($1, $2, $3, 'miner', '1', $4, 'sita') RETURNING *";

test('PostgreSQL: start, finish once, nothing else changes; delete and truncate refused; evidence run_id points at a real run; repeat start is safe', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS pa_run, pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');   // throwaway database only
    const s = R.register(Reg.register(createSchema()));
    await s.run(pool); await s.run(pool);                                                  // twice: every statement is safe to repeat
    const q = (sql, p) => pool.query(sql, p);
    const run = (await q(INS, ['discovery', '["demo"]', '{"hash":"x"}', '{"q_max":0.05}'])).rows[0];
    assert.deepStrictEqual([run.n_tests, run.finished_at, run.kind], [null, null, 'discovery']);
    await assert.rejects(q(INS, ['other', '["demo"]', '{}', '{}']), /check constraint/);
    await assert.rejects(q(INS, ['discovery', '[]', '{}', '{}']), /check constraint/);
    await assert.rejects(q(INS, ['discovery', '{}', '{}', '{}']), /check constraint/);
    await assert.rejects(q('UPDATE pa_run SET n_tests = 3 WHERE id = $1', [run.id]), /keeps its record/);        // n_tests without finished_at (the guard answers before the CHECK)
    await assert.rejects(q("UPDATE pa_run SET finished_at = now() WHERE id = $1", [run.id]), /keeps its record/);  // finished_at without n_tests
    await assert.rejects(q("UPDATE pa_run SET n_tests = 3, finished_at = now(), params = '{}' WHERE id = $1", [run.id]), /keeps its record/);
    await assert.rejects(q("UPDATE pa_run SET n_tests = 3, finished_at = now(), run_by = 'x' WHERE id = $1", [run.id]), /keeps its record/);
    const done = (await q('UPDATE pa_run SET n_tests = 3, finished_at = now() WHERE id = $1 RETURNING *', [run.id])).rows[0];
    assert.deepStrictEqual([done.n_tests, done.params, done.batches], [3, { q_max: 0.05 }, ['demo']]);
    for (const sql of ['UPDATE pa_run SET n_tests = 4', 'UPDATE pa_run SET finished_at = now()', 'DELETE FROM pa_run', 'TRUNCATE pa_run']) await assert.rejects(q(sql), /keeps its record|cannot truncate/, sql);
    const pat = (await q("INSERT INTO pa_pattern (created_by, kind) VALUES ('t', 'discovered') RETURNING id")).rows[0];
    await q("INSERT INTO pa_pattern_version (pattern_id, version, definition, definition_hash, title, created_by) VALUES ($1, 1, '{}', $2, 'one', 't')", [pat.id, 'a'.repeat(64)]);
    const ev = "INSERT INTO pa_evidence (run_id, pattern_id, version, stats, stat_status) VALUES ($1, $2, 1, '{}', 'ok') RETURNING id";
    assert.ok((await q(ev, [run.id, pat.id])).rows[0].id);
    assert.ok((await q(ev, [null, pat.id])).rows[0].id);                                    // evidence of Test Your Cascade has no run
    await assert.rejects(q(ev, [run.id + 99, pat.id]), /foreign key/);
    assert.strictEqual((await q('SELECT count(*)::int AS n FROM pa_run')).rows[0].n, 1);
  } finally { await pool.end(); }
});
