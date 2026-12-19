// Row O6e tests: run-source.js numeric method and the numeric group of runDiscovery (progress, cancel, masked result). Fake pool and fake source: no database.
// Run: node --test test/run-discovery-numeric.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makeRunSource } = require('../run-source');
const { runDiscovery, discoveryTotal, JOB_STEPS, readRunParams } = require('../run');
const { createJobs } = require('../jobs');

const AN = { system: 'S', code: 'dm2' }, el = (c) => ({ system: 'S', code: c });
const row = (n_pairs, sp, pe = sp, left = [10, 10, 10]) => ({ n_patients: n_pairs + left[0] + left[1] + left[2], n_pairs, only_a: left[0], only_b: left[1], neither: left[2], pearson_r: pe, spearman_r: sp });
const P = () => readRunParams(['numeric'], { numeric: { unit_a: '%', unit_b: 'kg' } });
const T = (...n) => n.map((c) => ({ anchor: AN, a: el(c), b: el('weight') }));
const quiet = { error() {} };
const RUN = { batches: ['demo'], algorithm: 'miner', algo_version: '1', run_by: 'sita@example.org' };
const fakeDb = () => ({ query: async (sql, v) => sql.startsWith('INSERT')
  ? { rows: [{ id: '4', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'miner', algo_version: '1', params: {}, n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }] }
  : { rows: [{ id: '4', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'miner', algo_version: '1', params: {}, n_tests: v[1], started_at: new Date(0), finished_at: new Date(1), run_by: 'sita@example.org' }] } });
const job = (registry, source, targets) => {
  const p = P(), id = registry.create({ owner: 'sita@example.org', kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(p) });
  return { id, done: runDiscovery({ registry, id, db: fakeDb(), run: RUN, params: p, source, targets, version: async (d, b) => ({ batch: b, counts: { rows: 1 }, hash: 'h' }), logger: quiet }) };
};

test('source.numeric: ONE parameterised SELECT, codes and units as values, the row is checked; a bad row is refused', async () => {
  const calls = [], db = { query: async (text, values) => { calls.push({ text, values }); return { rows: [row(40, 0.7, 0.72)] }; } };
  const p = P().params.numeric, r = await makeRunSource(db, 'demo').numeric(AN, el('a'), el('weight'), p);
  assert.strictEqual(calls.length, 1);
  assert.ok(/^\s*(SELECT|WITH)/i.test(calls[0].text) && Array.isArray(calls[0].values) && !/INSERT|UPDATE|DELETE/i.test(calls[0].text));
  assert.ok(!calls[0].text.includes("'dm2'") && calls[0].values.includes('dm2') && calls[0].values.includes('%'));
  assert.deepStrictEqual(r, row(40, 0.7, 0.72));   // the aggregate row itself, for the runner to read
  const bad = { query: async () => ({ rows: [{ ...row(40, 0.7), n_patients: 5 }] }) };
  await assert.rejects(makeRunSource(bad, 'demo').numeric(AN, el('a'), el('weight'), p), /add up|whole/);
});

test('the job: numeric is one group, total 3; done 3 of 3; one run record; masked owner-only result with n_tests', async () => {
  assert.strictEqual(discoveryTotal(P()), 3);
  const reg = createJobs(), seen = [], src = { numeric: async (a, x, b, params) => { seen.push(x.code); return row(40, x.code === 'strong' ? 0.7 : 0.02); } };
  const j = job(reg, src, { numeric: T('strong', 'none') });
  await j.done;
  const s = reg.get(j.id, 'sita@example.org');
  assert.deepStrictEqual([s.state, s.done, s.total, seen], ['done', 3, 3, ['strong', 'none']]);
  assert.deepStrictEqual(Object.keys(s.result.results), ['numeric']);
  assert.deepStrictEqual([s.result.results.numeric.kind, s.result.n_tests, s.result.results.numeric.tests], ['numeric', 2, 2]);
  assert.ok(!JSON.stringify(s.result).includes('"summary"'), 'masked: no raw summary');
});

test('cancel: a cancel seen between targets leaves the run unfinished and no result', async () => {
  const reg = createJobs(); let id2;
  const src = { numeric: async () => { reg.cancel(id2, 'sita@example.org'); return row(40, 0.7); } };
  const j = job(reg, src, { numeric: T('a', 'b', 'c') }); id2 = j.id;
  await j.done;
  const s = reg.get(j.id, 'sita@example.org');
  assert.notStrictEqual(s.state, 'done'); assert.ok(!s.result);
});

test('no targets for the numeric group fails closed (BAD_RUN), never an empty pass', async () => {
  const reg = createJobs(), j = job(reg, { numeric: async () => row(40, 0.7) }, {});
  await j.done;
  const s = reg.get(j.id, 'sita@example.org');
  assert.strictEqual(s.state, 'failed');
});
