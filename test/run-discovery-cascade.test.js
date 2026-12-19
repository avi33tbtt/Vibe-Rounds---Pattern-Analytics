// Row O4e tests: the cascade group of runDiscovery and the cascade methods of makeRunSource. Fake sources and a fake pool: no real database, no LLM.
// Run: node --test test/run-discovery-cascade.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { readRunParams, runDiscovery, discoveryTotal, JOB_STEPS } = require('../run');
const { makeRunSource } = require('../run-source');
const { createJobs } = require('../jobs');

const OWNER = 'sita@example.org';
const D = (n) => `2020-01-${String(n).padStart(2, '0')}`;
const St = (day, ...elements) => ({ elements, t: D(day), t_precision: 'day' });
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const OB = 'S|obesity', HT = 'S|htn';
const sequences = [...rep(20, () => [St(1, OB), St(5, HT)]), ...rep(6, () => [St(3, 'S|flu')])];
const tableRun = ({ a, b, c, d }) => {
  const rows = [];
  const add = (k, cls, steps) => { for (let i = 0; i < k; i++) rows.push({ id: `pid${rows.length}`, class: cls, steps: [...steps] }); };
  add(a, 'complete', ['matched', 'matched']); add(b, 'partial', ['matched', 'absent']);
  add(c, 'no_first_step', ['absent', 'matched']); add(d, 'no_first_step', ['absent', 'absent']);
  return { patients: rows };
};
const strata = (h, o) => ({ crude_direction: 'positive', strata: { age_band: [{ stratum: '18 to 44', patients: '<5', table: { a: '<5', b: '<5', c: '<5', d: '<5' }, measures: null, direction: null, assessable: false, disagrees: null }] }, disagreement: false, disagreement_note: null, reverse_order: null, limitations: [] });
const source = (hook) => ({
  sequences: async (o) => { if (hook) hook(o); if (o.onProgress) { o.onProgress({ phase: 'counts', done: 1, total: 2 }); o.onProgress({ phase: 'rows', done: 2, total: 2 }); } return { ok: true, status: null, stopped: false, reasons: [], n: sequences.length, sequences, n_sequences: sequences.length }; },
  cascadeTable: async () => tableRun({ a: 20, b: 0, c: 2, d: 60 }),
  cascadeStrata: async (h, o) => strata(h, o)
});
const fakeDb = () => {
  const log = [];
  return { log, query: async (sql, v) => {
    log.push(sql.split(' ')[0]);
    if (sql.startsWith('INSERT')) return { rows: [{ id: '5', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }] };
    return { rows: [{ id: '5', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'm', algo_version: '1', params: {}, n_tests: v[1], started_at: new Date(0), finished_at: new Date(1), run_by: OWNER }] };
  } };
};
const RUN = { batches: ['demo'], algorithm: 'm', algo_version: '1', run_by: OWNER };
const quiet = { error() {} };
const P = () => readRunParams(['cascade'], { cascade: { min_patients: 5 } });
const go = (registry, over = {}) => {
  const p = P(), db = fakeDb(), id = registry.create({ owner: OWNER, kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(p) });
  return { p, db, id, done: runDiscovery({ registry, id, db, run: RUN, params: p, source: source(), version: async (d, b) => ({ batch: b, counts: {}, hash: 'h' }), logger: quiet, ...over }) };
};

test('O4e: the cascade kind is one group: total 3 (start, cascade, finish), done 3 of 3, n_tests is the cascade tests, one INSERT and one UPDATE', async () => {
  const reg = createJobs(), j = go(reg);
  assert.strictEqual(discoveryTotal(j.p), 3);
  await j.done;
  const s = reg.get(j.id, OWNER);
  assert.deepStrictEqual([s.state, s.done, s.total, j.db.log], ['done', 3, 3, ['INSERT', 'UPDATE']]);
  assert.deepStrictEqual(Object.keys(s.result.results), ['cascade']);
  const r = s.result.results.cascade;
  assert.ok(r.tests >= 1);
  assert.strictEqual(s.result.n_tests, r.tests);
  assert.ok(r.items.every((i) => i.label === 'exploratory' || typeof i.label === 'string'));
});

test('O4e: the cascade group is mixed with another kind: groups in order, n_tests is the sum of the groups', async () => {
  const reg = createJobs(), p = readRunParams(['association', 'cascade'], { cascade: { min_patients: 5 } });
  const dict = [['a', 40], ['b', 40]].map(([code, patients]) => ({ resource: 'Any', system: 'S', code, display: code, count: patients, patients }));
  const db = fakeDb(), id = reg.create({ owner: OWNER, kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(p) });
  const src = { ...source(), dictionary: async () => dict, pairCounts: async () => ({ n: 100, both: 30, a_only: 10, b_only: 10, neither: 50 }) };
  await runDiscovery({ registry: reg, id, db, run: RUN, params: p, source: src, version: async (d, b) => ({ batch: b, counts: {}, hash: 'h' }), logger: quiet });
  const s = reg.get(id, OWNER);
  assert.deepStrictEqual([s.state, s.total, Object.keys(s.result.results)], ['done', 4, ['association', 'cascade']]);
  assert.strictEqual(s.result.n_tests, s.result.results.association.tests + s.result.results.cascade.tests);
});

test('O4e: the job result is masked and owner-only: no patient id, no step time, a stranger sees nothing', async () => {
  const reg = createJobs(), j = go(reg);
  await j.done;
  const text = JSON.stringify(reg.get(j.id, OWNER).result);
  assert.ok(!/pid\d/.test(text), 'no patient id');
  assert.ok(!/2020-01-/.test(text), 'no step date');
  assert.strictEqual(reg.get(j.id, 'other@example.org'), null);
});

test('O4e: progress is a number of a number: the partial names the group and counts, the sequence phase reaches the job', async () => {
  const seen = [], reg = createJobs(), p = P(), id = reg.create({ owner: OWNER, kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(p) });
  const orig = reg.partial.bind(reg);
  reg.partial = (i, x) => { seen.push(x); return orig(i, x); };
  await runDiscovery({ registry: reg, id, db: fakeDb(), run: RUN, params: p, source: source(), version: async (d, b) => ({ batch: b, counts: {}, hash: 'h' }), logger: quiet });
  assert.ok(seen.some((x) => x.group === 'cascade' && x.pairs_total === 2 && x.pairs_done === 2));
  assert.deepStrictEqual(seen[seen.length - 1], { groups_done: 1, groups_total: 1, tests: seen[seen.length - 1].tests });
});

test('O4e: cancel while the cascade group runs: the run stays unfinished (no UPDATE), no result', async () => {
  const reg = createJobs(), p = P(), db = fakeDb(), id = reg.create({ owner: OWNER, kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(p) });
  await runDiscovery({ registry: reg, id, db, run: RUN, params: p, version: async (d, b) => ({ batch: b, counts: {}, hash: 'h' }), logger: quiet,
    source: source(() => reg.cancel(id, OWNER)) });
  const s = reg.get(id, OWNER);
  assert.notStrictEqual(s.state, 'done');
  assert.deepStrictEqual(db.log, ['INSERT']);
  assert.ok(s.result === undefined || s.result === null);
});

test('O4e: a source that fails inside the cascade group fails the job with DISCOVERY_FAILED, the message is not logged', async () => {
  const logged = [], reg = createJobs(), j = go(reg, { logger: { error: (...a) => logged.push(a.join(' ')) }, source: { ...source(), cascadeTable: async () => { throw new Error('secret value 42'); } } });
  await j.done;
  const s = reg.get(j.id, OWNER);
  assert.deepStrictEqual([s.state, j.db.log], ['failed', ['INSERT']]);
  assert.ok(!logged.join(' ').includes('secret'));
});

test('O4e: makeRunSource gives sequences, cascadeTable and cascadeStrata; every statement is a parameterised SELECT; a cancel throws code cancelled', async () => {
  const sent = [];
  const db = { query: async (text, values) => { sent.push({ text, values }); return { rows: [] }; } };
  const src = makeRunSource(db, 'demo');
  assert.deepStrictEqual(['sequences', 'cascadeTable', 'cascadeStrata'].map((k) => typeof src[k]), ['function', 'function', 'function']);
  const hyp = { pattern: ['S|a', 'S|b'], steps: [{ system: 'S', code: 'a' }, { system: 'S', code: 'b' }], window_days: 30 };
  const seq = await src.sequences({ params: readRunParams(['cascade'], {}).params.cascade });
  assert.strictEqual(seq.ok, false);                                    // an empty batch has too few patients: no sequences, never a guess
  const t = await src.cascadeTable(hyp, {});
  assert.strictEqual(t.total, 0);
  const st = await src.cascadeStrata(hyp, { mask: true });
  assert.ok(st && st.strata);
  assert.ok(sent.length > 0 && sent.every((c) => /^\s*(SELECT|WITH)/i.test(c.text) && !/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT)\b/i.test(c.text) && Array.isArray(c.values)));
  await assert.rejects(src.cascadeTable(hyp, { isCancelled: () => true }), (e) => e.code === 'cancelled');
  await assert.rejects(src.cascadeStrata(hyp, { isCancelled: () => true }), (e) => e.code === 'cancelled');
  assert.throws(() => makeRunSource(db, 'x;drop'), /Invalid batch id/);
  // min_gap_days cannot be tested by the hypothesis schema: refused, not dropped, and no statement was sent for it
  const n = sent.length;
  await assert.rejects(src.cascadeTable({ ...hyp, min_gap_days: 2 }, {}), (e) => e.code === 'invalid' && /minimum gap/.test(e.message));
  await assert.rejects(src.cascadeStrata({ ...hyp, min_gap_days: 2 }, {}), /minimum gap/);
  assert.strictEqual(sent.length, n);
});
