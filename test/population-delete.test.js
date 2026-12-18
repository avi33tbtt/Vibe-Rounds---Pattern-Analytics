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

// Row PP5: remove() in one transaction. A fake pool hands out a client that records every statement.
function txPool(tables, views, summaries, failOn) {
  const base = fakePool(tables, views, summaries), log = [];
  const client = {
    async query(sql, params) {
      log.push(sql.trim().split('\n')[0]);
      if (failOn && failOn.test(sql)) throw new Error('boom');
      if (/^(BEGIN|COMMIT|ROLLBACK|DROP|DELETE|SELECT pg_advisory)/.test(sql.trim())) return { rows: [] };
      if (/^INSERT INTO population_deleted/.test(sql.trim())) return { rows: [{ id: 7, deleted_at: 't' }] };
      return base.query(sql, params);
    },
    release() { log.push('release'); }
  };
  return { log, connect: async () => client };
}

test('remove: drops views and tables, deletes summaries, writes the tombstone, then commits', async () => {
  const p = txPool({ fhir_patient_demo_1: 3, fhir_observation_demo_1: 80, fhir_patient_demo_2: 6 }, ['cce_demo_1'], 4);
  const r = await D.remove(p, 'group:demo', 'admin@example.org', { busy: () => false });
  assert.deepStrictEqual([r.ok, r.batches, r.tombstone_id, r.removed.tables], [true, ['demo_1', 'demo_2'], 7, 3]);
  const sql = p.log.join('\n');
  assert.deepStrictEqual(p.log.filter((l) => /^(BEGIN|COMMIT|ROLLBACK)/.test(l)), ['BEGIN', 'COMMIT']);
  assert.deepStrictEqual(p.log.filter((l) => /^DROP/.test(l)), ['DROP VIEW IF EXISTS cce_demo_1', 'DROP TABLE IF EXISTS fhir_patient_demo_1', 'DROP TABLE IF EXISTS fhir_observation_demo_1', 'DROP TABLE IF EXISTS fhir_patient_demo_2']);
  assert.ok(sql.indexOf('DELETE FROM batch_summary') < sql.indexOf('INSERT INTO population_deleted'));
  assert.strictEqual(p.log[p.log.length - 1], 'release');
});

test('remove: refuses emr, unknown and bad keys and a running job, changing nothing', async () => {
  const mk = () => txPool({ fhir_patient_ok: 1, fhir_patient_emr: 5 }, [], 0);
  for (const [k, code, busy] of [['batch:emr', 'RESERVED', false], ['batch:nope', 'NO_POPULATION', false], ["batch:ok'; DROP", 'BAD_KEY', false], ['batch:ok', 'JOB_RUNNING', true]]) {
    const p = mk(), r = await D.remove(p, k, 'a@b.c', { busy: () => busy });
    assert.deepStrictEqual([r.ok, r.refused.code], [false, code], k);
    assert.ok(!p.log.some((l) => /^(DROP|DELETE|INSERT)/.test(l)), `${k}: nothing changed`);
    assert.ok(code === 'BAD_KEY' ? !p.log.length : p.log.includes('ROLLBACK'), `${k}: a bad key opens nothing, the others roll back`);
    assert.ok(!p.log.includes('COMMIT'));
  }
});

test('remove: any failure rolls back and is rethrown; no commit', async () => {
  const p = txPool({ fhir_patient_ok: 1, fhir_observation_ok: 2 }, [], 0, /^\s*DROP TABLE IF EXISTS fhir_observation_ok/);
  await assert.rejects(D.remove(p, 'batch:ok', 'a@b.c', { busy: () => false }), /boom/);
  assert.ok(p.log.includes('ROLLBACK') && !p.log.includes('COMMIT') && p.log.at(-1) === 'release');
});

test('PostgreSQL: remove deletes one batch of a group and keeps the other; the tombstone stays', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  const base = `prem${process.pid}`, a = `${base}_1`, b = `${base}_2`;
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS batch_summary (batch text NOT NULL, kind text NOT NULL, dataset_hash text NOT NULL, payload jsonb NOT NULL, computed_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (batch, kind))');
    await D.register(createSchema()).run(pool);
    for (const x of [a, b]) { for (const sql of ddlFor(x)) await pool.query(sql); await pool.query(viewSql(x)); await pool.query(`INSERT INTO fhir_patient_${x} (fhir_resource_id, patient_id) VALUES ('p', 'pat')`); await pool.query("INSERT INTO batch_summary (batch, kind, dataset_hash, payload) VALUES ($1, $2, repeat('a', 64), '{}'::jsonb)", [x, KINDS[0]]); }
    const r = await D.remove(pool, `batch:${a}`, 'admin@example.org', { busy: () => false });
    assert.strictEqual(r.ok, true);
    const left = (await pool.query("SELECT tablename FROM pg_tables WHERE tablename LIKE $1", [`%\\_${a}`])).rows.length;
    assert.strictEqual(left, 0);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM fhir_patient_' + b)).rows[0].n, 1, 'the other batch is untouched');
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM batch_summary WHERE batch = $1', [b])).rows[0].n, 1);
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM population_deleted WHERE id = $1', [r.tombstone_id])).rows[0].n, 1);
    const g = await D.remove(pool, `group:${base}`, 'admin@example.org', { busy: () => true });
    assert.strictEqual(g.refused.code, 'JOB_RUNNING');
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM fhir_patient_' + b)).rows[0].n, 1, 'a refused group deletes none');
  } finally {
    await pool.query('DELETE FROM batch_summary WHERE batch = ANY($1)', [[a, b]]).catch(() => {});
    for (const r of (await pool.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1 OR tablename LIKE $2', [`%\\_${a}`, `%\\_${b}`])).rows) await pool.query(`DROP TABLE ${r.tablename} CASCADE`);
    await pool.end();
  }
});
