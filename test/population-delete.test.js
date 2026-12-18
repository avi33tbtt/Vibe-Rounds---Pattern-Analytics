// Row PP4 tests: the delete plan (dry run) and the tombstone table. The PostgreSQL part needs SMOKE_DATABASE_URL (throwaway database).
// Run: node --test test/population-delete.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSchema } = require('../schema');
const { ddlFor, FHIR_TABLES } = require('../fhir-tables');
const { viewSql } = require('../cce');
const { KINDS } = require('../batch-summary');
const D = require('../population-delete');

const url = process.env.SMOKE_DATABASE_URL;

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'population-delete.js'), '--selftest']).toString(), /self-test: all checks passed/);
});

// A pool that knows which tables exist and how many rows each has; it records every statement.
function fakePool(tables, views = [], summaries = 0, seen = []) {
  return {
    seen,
    query: async (sql, params) => {
      seen.push(sql);
      if (sql.includes("c.relkind = 'r' AND left(")) return { rows: [...new Set(Object.keys(tables).filter((t) => t.startsWith('fhir_patient_')).map((t) => t.slice(13)))].map((batch) => ({ batch })) };
      if (sql.includes('relname = ANY')) return { rows: [...Object.keys(tables).filter((t) => params[0].includes(t)).map((name) => ({ name, kind: 'r' })), ...views.filter((v) => params[0].includes(v)).map((name) => ({ name, kind: 'v' }))] };
      if (sql.includes('FROM batch_summary')) return { rows: [{ n: summaries }] };
      const t = /FROM (\w+)$/.exec(sql);
      return { rows: [{ n: tables[t[1]] }] };
    }
  };
}

test('a plan lists tables, rows, views and summaries with every count under 5 masked, and changes nothing', async () => {
  const tables = { fhir_patient_demo_1: 3, fhir_observation_demo_1: 80, fhir_patient_demo_2: 6, fhir_diagnosis_demo_2: 2 };
  const pool = fakePool(tables, ['cce_demo_1'], 4);
  const g = await D.plan(pool, 'group:demo');
  assert.deepStrictEqual([g.ok, g.batches, g.views, g.summaries], [true, ['demo_1', 'demo_2'], ['cce_demo_1'], '<5']);
  assert.deepStrictEqual(g.tables, [{ name: 'fhir_patient_demo_1', rows: '<5' }, { name: 'fhir_observation_demo_1', rows: 80 }, { name: 'fhir_patient_demo_2', rows: 6 }, { name: 'fhir_diagnosis_demo_2', rows: '<5' }]);
  assert.deepStrictEqual(g.tombstone.counts, { tables: 4, views: 1, summaries: '<5', rows: 91, by_resource: [{ resource: 'Patient', rows: 9 }, { resource: 'Observation', rows: 80 }, { resource: 'Condition', rows: '<5' }] });
  assert.deepStrictEqual([g.runs.recorded, g.tombstone.population_key, g.tombstone.batches], [false, 'group:demo', ['demo_1', 'demo_2']]);
  const b = await D.plan(pool, 'batch:demo_2');
  assert.deepStrictEqual([b.batches, b.views, b.tombstone.counts.rows], [['demo_2'], [], 8]);
  assert.ok(pool.seen.every((s) => /^\s*SELECT/i.test(s)), 'only SELECT statements ran');
});

test('bad, unknown and reserved keys are refused with a code; the key never reaches SQL text', async () => {
  const pool = fakePool({ fhir_patient_ok: 1, fhir_patient_emr: 5, fhir_patient_emr_2: 5 });
  const code = async (k) => (await D.plan(pool, k)).refused.code;
  for (const k of ['', 'ok', 'batch:Ok', "batch:ok'; DROP TABLE x;--", 'group:', null]) assert.strictEqual(await code(k), 'BAD_KEY', String(k));
  for (const k of ['batch:nope', 'group:ok_', 'group:o']) assert.strictEqual(await code(k), 'NO_POPULATION', k);
  for (const k of ['batch:emr', 'batch:emr_2', 'group:emr']) assert.strictEqual(await code(k), 'RESERVED', k);
  assert.ok(!pool.seen.join('\n').includes('DROP'));
});

test('PostgreSQL: the tombstone is append-only; a plan counts real rows and changes nothing', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  const base = `pdel${process.pid}`, one = `${base}_1`;
  try {
    const s = D.register(createSchema());
    await pool.query('CREATE TABLE IF NOT EXISTS batch_summary (batch text NOT NULL, kind text NOT NULL, dataset_hash text NOT NULL, payload jsonb NOT NULL, computed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (batch, kind))');
    await s.run(pool); await s.run(pool);                                                   // twice: safe to repeat
    for (const sql of ddlFor(one)) await pool.query(sql);
    await pool.query(viewSql(one));
    for (let i = 0; i < 7; i++) await pool.query(`INSERT INTO fhir_patient_${one} (fhir_resource_id, patient_id) VALUES ($1, $2)`, [`p${i}`, `pat${i}`]);
    await pool.query(`INSERT INTO fhir_diagnosis_${one} (fhir_resource_id, patient_id) VALUES ('c1', 'pat0')`);
    await pool.query("INSERT INTO batch_summary (batch, kind, dataset_hash, payload) SELECT $1, k, repeat('a', 64), '{}'::jsonb FROM unnest($2::text[]) k", [one, KINDS]);

    const before = (await pool.query(`SELECT (SELECT count(*) FROM fhir_patient_${one}) AS p, (SELECT count(*) FROM batch_summary WHERE batch = $1) AS s`, [one])).rows[0];
    const plan = await D.plan(pool, `batch:${one}`);
    const br = Object.fromEntries(plan.tombstone.counts.by_resource.map((x) => [x.resource, x.rows]));
    assert.deepStrictEqual([plan.ok, plan.views, plan.summaries, plan.tombstone.counts.rows, { Patient: br.Patient, Condition: br.Condition, Encounter: br.Encounter }], [true, [`cce_${one}`], '<5', 8, { Patient: 7, Condition: '<5', Encounter: '<5' }]);
    assert.strictEqual(plan.tables.length, FHIR_TABLES.length + 1, 'every table of the batch, organization included');
    const after = (await pool.query(`SELECT (SELECT count(*) FROM fhir_patient_${one}) AS p, (SELECT count(*) FROM batch_summary WHERE batch = $1) AS s`, [one])).rows[0];
    assert.deepStrictEqual(after, before, 'a plan changes nothing');
    assert.ok(!JSON.stringify(plan).includes('pat0'), 'no patient ids');

    const t = await D.tombstone(pool, plan, 'admin@example.org');
    assert.ok(t.id && t.deleted_at);
    const row = (await pool.query('SELECT * FROM population_deleted WHERE id = $1', [t.id])).rows[0];
    assert.deepStrictEqual([row.population_key, row.batches, row.deleted_by, row.counts.rows], [`batch:${one}`, [one], 'admin@example.org', 8]);
    for (const sql of ['UPDATE population_deleted SET deleted_by = \'x\'', 'DELETE FROM population_deleted', 'TRUNCATE population_deleted']) await assert.rejects(pool.query(sql), /append-only/, sql);
    await assert.rejects(pool.query("INSERT INTO population_deleted (population_key, batches, counts, deleted_by) VALUES ('x; drop', '{a}', '{}', 'a')"), /check constraint/);
    await assert.rejects(pool.query("INSERT INTO population_deleted (population_key, batches, counts, deleted_by) VALUES ('batch:a', '{a}', '{}', '')"), /check constraint/);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM population_deleted WHERE id = $1', [t.id])).rows[0].n, 1, 'the tombstone is still there');
  } finally {
    await pool.query('DELETE FROM batch_summary WHERE batch = $1', [one]).catch(() => {});
    const t = await pool.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%\\_${one}`]);
    for (const r of t.rows) await pool.query(`DROP TABLE ${r.tablename} CASCADE`);
    await pool.end();
  }
});
