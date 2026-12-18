// Row C11c tests: startRun, finishRun, getRun (run record in pa_run). Fake pool always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/run-record.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { readRunParams, startRun, finishRun, getRun } = require('../run');
const { createSchema } = require('../schema');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP run-record PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

const P = readRunParams(['association'], {});
const RUN = () => ({ batches: ['demo'], algorithm: 'miner', algo_version: '1', params: P, run_by: 'sita' });
const ver = async (db, b) => ({ batch: b, counts: { fhir_patient: 3 }, hash: 'f'.repeat(64) });

function fakePool() {
  const calls = [], row = { id: '41', n_tests: null, started_at: new Date('2026-12-19T00:00:00Z'), finished_at: null };
  return { calls, query: async (text, values) => {
    calls.push({ text, values });
    if (text.startsWith('INSERT')) return { rows: [{ ...row, kind: values[0], batches: JSON.parse(values[1]), dataset_version: JSON.parse(values[2]), algorithm: values[3], algo_version: values[4], params: JSON.parse(values[5]), run_by: values[6] }] };
    if (text.startsWith('UPDATE')) return { rows: values[0] === '41' ? [{ ...row, kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'a', algo_version: '1', params: {}, n_tests: values[1], finished_at: new Date('2026-12-19T00:01:00Z'), run_by: 'sita' }] : [] };
    return { rows: values[0] === '41' ? [{ ...row, kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'a', algo_version: '1', params: {}, run_by: 'sita' }] : [] };
  } };
}

test('startRun: one parameterised INSERT, jsonb as JSON text, dataset version per batch, run_by kept; the record is open (not finished, no n_tests)', async () => {
  const db = fakePool(), seen = [];
  const run = await startRun(db, { ...RUN(), batches: ['demo', 'second'] }, { version: async (d, b) => { seen.push(b); return ver(d, b); } });
  assert.deepStrictEqual(seen, ['demo', 'second']);
  assert.strictEqual(db.calls.length, 1);
  const c = db.calls[0];
  assert.ok(/^INSERT INTO pa_run \(kind, batches, dataset_version, algorithm, algo_version, params, run_by\) VALUES \(\$1, \$2::jsonb, \$3::jsonb, \$4, \$5, \$6::jsonb, \$7\) RETURNING/.test(c.text));
  assert.ok(!c.text.includes('sita') && !c.text.includes('demo') && !c.text.includes('miner'));         // values travel as parameters only
  assert.deepStrictEqual([c.values[0], c.values[1], c.values[6]], ['discovery', '["demo","second"]', 'sita']);
  assert.strictEqual(JSON.parse(c.values[2]).length, 2);
  assert.deepStrictEqual(JSON.parse(c.values[5]).kinds, ['association']);
  assert.deepStrictEqual([run.id, run.kind, run.finished, run.n_tests, run.finished_at, run.run_by], ['41', 'discovery', false, null, null, 'sita']);
  assert.deepStrictEqual(run.params.params.association.q_max, 0.05);
});

test('startRun reads the dataset version with the read-only pool when one is given, and writes with the other', async () => {
  const w = fakePool(), r = { query: async () => { throw new Error('the real datasetVersion would run here'); } }, used = [];
  await startRun(w, RUN(), { readDb: r, version: async (d, b) => { used.push(d === r); return ver(d, b); } });
  assert.deepStrictEqual(used, [true]);
  assert.strictEqual(w.calls.length, 1);
  await assert.rejects(startRun(w, RUN(), { readDb: r }), /real datasetVersion/);      // without opts.version the real one runs, on readDb
  assert.strictEqual(w.calls.length, 1);                                                // and nothing was inserted when it failed
});

test('startRun refuses a bad batch id (the real datasetVersion checks it) before anything is written', async () => {
  const db = fakePool();
  await assert.rejects(startRun(db, { ...RUN(), batches: ['x;drop'] }, { readDb: { query: async () => ({ rows: [] }) } }), /Invalid batch/);
  assert.strictEqual(db.calls.length, 0);
});

test('startRun refuses bad input: kind, batches, texts, params that did not come from readRunParams', async () => {
  const db = fakePool(), o = { version: ver };
  for (const [patch, re] of [[{ kind: 'x' }, /kind/], [{ batches: [] }, /batches/], [{ batches: ['a', 'a'] }, /different/], [{ batches: [''] }, /batches/], [{ batches: 'demo' }, /batches/],
    [{ algorithm: '' }, /algorithm/], [{ algo_version: undefined }, /algo_version/], [{ run_by: ' ' }, /run_by/], [{ params: {} }, /readRunParams/], [{ params: { kinds: [], params: {} } }, /readRunParams/], [{ params: null }, /readRunParams/]]) {
    await assert.rejects(startRun(db, { ...RUN(), ...patch }, o), (e) => e.code === 'invalid' && re.test(e.message), JSON.stringify(Object.keys(patch)));
  }
  await assert.rejects(startRun(db, null, o), /batches/);
  assert.strictEqual((await startRun(db, { ...RUN(), kind: 'revalidation' }, o)).kind, 'revalidation');
  assert.strictEqual(db.calls.length, 1);
});

test('finishRun: one UPDATE that only touches an unfinished run, n_tests recorded; unknown or already finished run is refused with code not_found; bad ids and counts refused', async () => {
  const db = fakePool(), r = await finishRun(db, '41', 12);
  assert.ok(/^UPDATE pa_run SET n_tests = \$2, finished_at = now\(\) WHERE id = \$1 AND finished_at IS NULL RETURNING/.test(db.calls[0].text));
  assert.deepStrictEqual([db.calls[0].values, r.n_tests, r.finished, r.id], [['41', 12], 12, true, '41']);
  assert.strictEqual((await finishRun(db, 41, 0)).n_tests, 0);
  await assert.rejects(finishRun(db, '99', 1), (e) => e.code === 'not_found');
  for (const id of ['0', '-1', '1; DROP', '', 1.5, null, undefined, '01']) await assert.rejects(finishRun(db, id, 1), (e) => e.code === 'invalid', String(id));
  for (const n of [-1, 1.5, '3', null, undefined]) await assert.rejects(finishRun(db, '41', n), /n_tests/, String(n));
});

test('getRun: parameterised SELECT, the run or null; a bad id is refused', async () => {
  const db = fakePool();
  assert.strictEqual((await getRun(db, '41')).run_by, 'sita');
  assert.ok(/^SELECT .* FROM pa_run WHERE id = \$1$/.test(db.calls[0].text) && db.calls[0].values[0] === '41');
  assert.strictEqual(await getRun(db, '5'), null);
  await assert.rejects(getRun(db, 'x'), /whole number/);
});

test('PostgreSQL: start with the real dataset version, read back, finish once, finish again refused, the record cannot be rewritten', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const { TABLES } = require('../cce-quality');
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS pa_run, pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');   // throwaway database only
    for (const t of TABLES) await pool.query(`DROP TABLE IF EXISTS ${t}_c11c; CREATE TABLE ${t}_c11c (fhir_resource_id text, json_content jsonb)`);
    await pool.query("INSERT INTO fhir_patient_c11c VALUES ('p1', '{\"a\":1}'), ('p2', '{\"a\":2}')");
    const s = require('../run-schema').register(require('../registry-schema').register(createSchema()));
    await s.run(pool);
    const run = await startRun(pool, { ...RUN(), batches: ['c11c'] });
    assert.deepStrictEqual([run.finished, run.n_tests, run.dataset_version[0].batch, run.dataset_version[0].counts.fhir_patient], [false, null, 'c11c', 2]);
    assert.match(run.dataset_version[0].hash, /^[0-9a-f]{64}$/);
    const again = await getRun(pool, run.id);
    assert.deepStrictEqual([again.params.kinds, again.batches, again.run_by, again.finished], [['association'], ['c11c'], 'sita', false]);
    const done = await finishRun(pool, run.id, 5);
    assert.deepStrictEqual([done.n_tests, done.finished, done.params, done.dataset_version], [5, true, again.params, again.dataset_version]);
    await assert.rejects(finishRun(pool, run.id, 6), (e) => e.code === 'not_found');
    assert.strictEqual((await getRun(pool, run.id)).n_tests, 5);
    await assert.rejects(pool.query('UPDATE pa_run SET n_tests = 9'), /keeps its record/);
    assert.strictEqual(await getRun(pool, '99999'), null);
    const next = await startRun(pool, { ...RUN(), batches: ['c11c'] });
    assert.strictEqual(next.dataset_version[0].hash, run.dataset_version[0].hash);          // same stored data, same hash
    assert.ok(Number(next.id) > Number(run.id));
  } finally { await pool.end(); }
});
