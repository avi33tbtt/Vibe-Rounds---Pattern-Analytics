// Row D1 tests: registry tables are append-only. Pure part always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/registry-schema.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSchema } = require('../schema');
const R = require('../registry-schema');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP registry-schema PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'registry-schema.js'), '--selftest']).toString(), /selftest: ok/);
});

const H = (c) => c.repeat(64);

test('PostgreSQL: ids, versions and evidence; UPDATE and DELETE rejected; repeat start is safe', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');   // throwaway database only
    const s = R.register(createSchema());
    await s.run(pool); await s.run(pool);                                                  // twice: every statement is safe to repeat
    const q = (sql, p) => pool.query(sql, p);
    const p1 = (await q("INSERT INTO pa_pattern (created_by, kind) VALUES ('t', 'hypothesis') RETURNING *")).rows[0];
    const p2 = (await q("INSERT INTO pa_pattern (created_by, kind) VALUES ('t', 'discovered') RETURNING id")).rows[0];
    assert.strictEqual(p1.id, 'PAT-000001'); assert.strictEqual(p2.id, 'PAT-000002'); assert.strictEqual(p1.current_version, 1);
    await q("INSERT INTO pa_pattern_version (pattern_id, version, definition, definition_hash, title, created_by) VALUES ($1, 1, '{}', $2, 'one', 't')", [p1.id, H('a')]);
    await assert.rejects(q("INSERT INTO pa_pattern_version (pattern_id, version, definition, definition_hash, title, created_by) VALUES ($1, 1, '{}', $2, 'dup version', 't')", [p1.id, H('b')]), /duplicate key/);
    await assert.rejects(q("INSERT INTO pa_pattern_version (pattern_id, version, definition, definition_hash, title, created_by) VALUES ($1, 2, '{}', $2, 'dup hash', 't')", [p1.id, H('a')]), /duplicate key/);
    await assert.rejects(q("INSERT INTO pa_pattern_version (pattern_id, version, definition, definition_hash, title, created_by) VALUES ($1, 2, '{}', 'nothex', 'bad', 't')", [p1.id]), /check constraint/);
    await q("INSERT INTO pa_pattern_version (pattern_id, version, definition, definition_hash, title, created_by) VALUES ($1, 2, '{\"x\":1}', $2, 'two', 't')", [p1.id, H('c')]);
    await q('UPDATE pa_pattern SET current_version = 2 WHERE id = $1', [p1.id]);           // the one allowed change: current_version rises
    const ev = (await q("INSERT INTO pa_evidence (pattern_id, version, stats, stat_status) VALUES ($1, 1, '{\"a\":1}', 'ok') RETURNING id", [p1.id])).rows[0];
    await assert.rejects(q("INSERT INTO pa_evidence (pattern_id, version, stats, stat_status) VALUES ($1, 9, '{}', 'ok')", [p1.id]), /foreign key/);
    const no = /append-only|keeps its history|cannot truncate a table referenced/;   // TRUNCATE on a referenced table is refused by PostgreSQL itself
    for (const sql of [
      "UPDATE pa_pattern_version SET title = 'changed' WHERE version = 1", 'DELETE FROM pa_pattern_version', 'TRUNCATE pa_pattern_version',
      "UPDATE pa_evidence SET stat_status = 'changed'", 'DELETE FROM pa_evidence', 'TRUNCATE pa_evidence',
      "UPDATE pa_pattern SET kind = 'other'", 'UPDATE pa_pattern SET current_version = 1', "UPDATE pa_pattern SET id = 'PAT-999999'", "UPDATE pa_pattern SET created_by = 'x'", 'DELETE FROM pa_pattern', 'TRUNCATE pa_pattern'
    ]) await assert.rejects(q(sql), no, sql);
    assert.strictEqual((await q('SELECT count(*)::int AS n FROM pa_pattern_version')).rows[0].n, 2);
    assert.strictEqual((await q('SELECT title FROM pa_pattern_version WHERE version = 1')).rows[0].title, 'one');
    assert.strictEqual((await q('SELECT current_version FROM pa_pattern WHERE id = $1', [p1.id])).rows[0].current_version, 2);
    assert.ok(ev.id);
  } finally { await pool.end(); }
});
