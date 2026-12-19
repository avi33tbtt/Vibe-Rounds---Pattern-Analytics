// Row O5b tests: the `mode` of the cascade block (PD-22): readRunParams, runCascade, makeRunSource and the stored run.
// No database, no LLM: injected sources and a fake pool. Run: node --test test/run-cascade-mode.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { readRunParams, runCascade, runDiscovery, discoveryTotal, JOB_STEPS, DEMO_PARAMS } = require('../run');
const { makeRunSource } = require('../run-source');
const { createJobs } = require('../jobs');

const block = (over) => readRunParams(['cascade'], { cascade: { min_patients: 5, ...over } });
const D = (n) => `2020-01-${String(n).padStart(2, '0')}`;
const St = (day, ...elements) => ({ elements, t: D(day), t_precision: 'day' });
const seqs = Array.from({ length: 12 }, () => [St(1, 'S|a'), St(5, 'S|b')]);
const rows = (a, b) => { const out = []; const add = (k, cls, steps) => { for (let i = 0; i < k; i++) out.push({ id: `pid${out.length}`, class: cls, steps: [...steps] }); }; add(a, 'complete', ['matched', 'matched']); add(b, 'partial', ['matched', 'absent']); add(2, 'no_first_step', ['absent', 'matched']); add(40, 'no_first_step', ['absent', 'absent']); return { patients: out }; };
const src = (seen) => ({
  sequences: async (o) => { seen.push(o); return { ok: true, status: null, stopped: false, reasons: [], n: seqs.length, sequences: seqs, n_sequences: seqs.length }; },
  cascadeTable: async () => rows(12, 0),
  cascadeStrata: async () => ({ crude_direction: 'positive', strata: {}, disagreement: false, disagreement_note: null, reverse_order: null, limitations: [] })
});

test('O5b params: mode is part of the cascade block; the demo value is mixed; the other two are a change from it', () => {
  assert.strictEqual(DEMO_PARAMS.cascade.mode, 'mixed');
  const d = block({});
  assert.deepStrictEqual([d.params.cascade.mode, d.changed.includes('cascade.mode')], ['mixed', false]);
  for (const m of ['conditions', 'observations']) {
    const r = block({ mode: m });
    assert.deepStrictEqual([r.params.cascade.mode, r.changed, r.demo_values], [m, ['cascade.min_patients', 'cascade.mode'], false]);
  }
  assert.ok(block({ mode: 'mixed' }).changed.every((c) => c !== 'cascade.mode'));
});

test('O5b params: anything but the three modes is refused, never read as a default; a mode for a kind that is not in the run is refused', () => {
  for (const bad of ['all', 'Mixed', '', 'medications', 1, null, ['mixed'], {}]) assert.throws(() => block({ mode: bad }), /params\.cascade\.mode must be/);
  assert.throws(() => readRunParams(['association'], { cascade: { mode: 'mixed' } }), /not in this run's kinds/);
  assert.throws(() => readRunParams(['association'], { association: { mode: 'mixed' } }), /not read by the association miner/);
});

test('O5b runCascade: the source gets the resource types of the mode; the result names the mode', async () => {
  const want = { conditions: ['Condition'], observations: ['Observation'], mixed: ['Condition', 'Observation'] };
  for (const [mode, res] of Object.entries(want)) {
    const seen = [], r = await runCascade(src(seen), block({ mode }).params.cascade, {});
    assert.deepStrictEqual([seen.length, seen[0].resources, r.mode], [1, res, mode]);
  }
});

test('O5b runCascade: a block without a mode reads as mixed; a bad mode is refused before the source is asked', async () => {
  const seen = [], p = { ...block({}).params.cascade };
  delete p.mode;
  const r = await runCascade(src(seen), p, {});
  assert.deepStrictEqual([seen[0].resources, r.mode], [['Condition', 'Observation'], 'mixed']);
  const none = [];
  await assert.rejects(runCascade(src(none), { ...p, mode: 'all' }, {}), /mode must be/);
  assert.strictEqual(none.length, 0);
});

test('O5b runCascade: the mode changes what is read, not the masking: a masked result still has no patient id and no step date', async () => {
  const r = await runCascade(src([]), block({ mode: 'conditions' }).params.cascade, {});
  const text = JSON.stringify(r);
  assert.ok(!/pid\d/.test(text) && !/2020-01-/.test(text));
});

test('O5b makeRunSource: sequences hands the resource list to the queries (one value array, both passes)', async () => {
  const sent = [];
  const db = { query: async (text, values) => { sent.push({ text, values }); return { rows: text.includes('GROUP BY system, code') ? [{ system: 'S', code: 'a', patients: 12, n: 12 }] : [] }; } };
  const params = block({}).params.cascade;
  await makeRunSource(db, 'demo').sequences({ params, resources: ['Observation'] });
  assert.ok(sent.length >= 2 && sent.every((q) => q.text.includes('resource = ANY') && q.values[q.values.length - 1].join() === 'Observation'));
  const plain = [];
  const db2 = { query: async (text, values) => { plain.push({ text, values }); return { rows: [] }; } };
  await makeRunSource(db2, 'demo').sequences({ params });
  assert.ok(plain.every((q) => !q.text.includes('resource = ANY')));   // no list: every type, as before
});

test('O5b the run: the mode is stored with the run parameters and shown in the masked job result', async () => {
  const stored = [], reg = createJobs(), p = block({ mode: 'observations' });
  const db = { query: async (sql, v) => {
    if (sql.startsWith('INSERT')) { stored.push(JSON.parse(v[5])); return { rows: [{ id: '8', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }] }; }
    return { rows: [{ id: '8', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'm', algo_version: '1', params: {}, n_tests: v[1], started_at: new Date(0), finished_at: new Date(1), run_by: 'sita' }] };
  } };
  const id = reg.create({ owner: 'sita', kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(p) });
  await runDiscovery({ registry: reg, id, db, run: { batches: ['demo'], algorithm: 'm', algo_version: '1', run_by: 'sita' }, params: p, source: src([]), version: async (d, b) => ({ batch: b, counts: {}, hash: 'h' }), logger: { error() {} } });
  const s = reg.get(id, 'sita');
  assert.strictEqual(s.state, 'done');
  assert.deepStrictEqual([stored[0].params.cascade.mode, s.result.results.cascade.mode, s.result.demo_values, s.result.changed.includes('cascade.mode')], ['observations', 'observations', false, true]);
});
