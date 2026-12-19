// Row C11h tests: runDiscovery as a job on the planted fixture: progress n of N, one n_tests, a masked owner-only result, cancel and failure leave the run unfinished.
// Counts are built in memory from the bundle; the database is a fake pool. Run: node --test test/run-discovery.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runDiscovery, discoveryTotal, JOB_STEPS, readRunParams, runAssociation, runSequence, runAnomaly } = require('../run');
const { createJobs } = require('../jobs');
const { classifyOrder, tallyOrder } = require('../miner-seq');

const DIR = path.join(__dirname, 'fixtures', 'planted');
const bundle = JSON.parse(fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'));
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const res = bundle.entry.map((e) => e.resource).filter((r) => r.resourceType !== 'Patient');
const els = new Map();
for (const r of res) {
  const c = r.code.coding[0], k = `${c.system}|${c.code}`, t = r.onsetDateTime || r.effectiveDateTime, p = r.subject.reference.replace('Patient/', '');
  if (!els.has(k)) els.set(k, { system: c.system, code: c.code, by: new Map() });
  const m = els.get(k).by, old = m.get(p);
  if (!old || (t && t < old)) m.set(p, t);
}
const dictionary = [...els.values()].map((e) => ({ resource: 'Any', system: e.system, code: e.code, display: '', count: e.by.size, patients: e.by.size }));
const by = (e) => els.get(`${e.system}|${e.code}`).by;
const source = (hook) => ({
  dictionary: async () => dictionary,
  pairCounts: async (p) => { if (hook) hook(); const A = by(p.a), B = by(p.b), both = [...A.keys()].filter((x) => B.has(x)).length; return { n: X.patients, both, a_only: A.size - both, b_only: B.size - both, neither: X.patients - A.size - B.size + both }; },
  seqCounts: async (pair, params) => {
    const A = by(pair.a), B = by(pair.b), both = [...A.keys()].filter((p) => B.has(p));
    const f = (m, p) => ({ t: m.get(p), kind: 'onset', precision: 'day' });
    const t = tallyOrder(both.map((p) => classifyOrder(f(A, p), f(B, p), params)));
    return { n: X.patients, both_present: both.length, a_then_b: t.a_then_b, b_then_a: t.b_then_a, same_day: t.same_day, neither: t.neither, no_time: t.no_time, kind_mismatch: t.kind_mismatch, too_coarse: t.too_coarse };
  }
});
const KINDS = ['association', 'sequence', 'unexpected', 'rare'];
const OVER = { association: { min_exposed: 15 }, sequence: { window_days: 3650, min_exposed: 10 }, unexpected: { min_exposed: 15, min_residual: 1, q_max: 0.2 }, rare: { min_exposed: 15 } };
const params = () => readRunParams(KINDS, OVER);
const fakeDb = () => {
  const log = [];
  return { log, query: async (sql, v) => {
    log.push(sql.split(' ')[0]);
    if (sql.startsWith('INSERT')) return { rows: [{ id: '3', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }] };
    return { rows: [{ id: '3', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'miner', algo_version: '1', params: {}, n_tests: v[1], started_at: new Date(0), finished_at: new Date(1), run_by: 'sita@example.org' }] };
  } };
};
const RUN = { batches: ['demo'], algorithm: 'miner', algo_version: '1', run_by: 'sita@example.org' };
const quiet = { error() {} };
const start = (registry, over = {}) => {
  const p = params(), db = fakeDb(), id = registry.create({ owner: 'sita@example.org', kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(p) });
  return { p, db, id, done: runDiscovery({ registry, id, db, run: RUN, params: p, source: source(), version: async (d, b) => ({ batch: b, counts: { rows: 1 }, hash: 'h' }), logger: quiet, ...over }) };
};

test('the job: 3 groups so total 5 (start, association, sequence, anomaly, finish); done 5 of 5; the run record is started once and finished once with n_tests', async () => {
  const reg = createJobs(), j = start(reg);
  assert.strictEqual(discoveryTotal(j.p), 5);
  await j.done;
  const s = reg.get(j.id, 'sita@example.org');
  assert.deepStrictEqual([s.state, s.done, s.total, j.db.log], ['done', 5, 5, ['INSERT', 'UPDATE']]);
  assert.deepStrictEqual([s.result.run_id, s.result.batches, s.result.kinds, s.result.demo_values, s.result.changed.length > 0], ['3', ['demo'], KINDS, false, true]);
  assert.deepStrictEqual(Object.keys(s.result.results), ['association', 'sequence', 'anomaly']);
});

test('n_tests is the sum over the groups: the association tests plus the sequence tests plus the unexpected-pair tests, the same numbers as the runners alone', async () => {
  const reg = createJobs(), j = start(reg);
  await j.done;
  const r = reg.get(j.id, 'sita@example.org').result, P = j.p.params;
  const a = await runAssociation(source(), P.association), q = await runSequence(source(), P.sequence), z = await runAnomaly(source(), { unexpected: P.unexpected, rare: P.rare });
  assert.deepStrictEqual([r.results.association.tests, r.results.sequence.tests, r.results.anomaly.tests], [a.tests, q.tests, z.tests]);
  assert.ok(a.tests > 0 && q.tests > 0 && z.tests > 0);
  assert.strictEqual(r.n_tests, a.tests + q.tests + z.tests);
});

test('the result is masked and holds counts and labels only: <5 shows, no raw counts, no ids, and it passes the job registry payload check (finish would throw otherwise)', async () => {
  const reg = createJobs(), j = start(reg);
  await j.done;
  const r = reg.get(j.id, 'sita@example.org').result, text = JSON.stringify(r);
  r.results.association.items.forEach((i) => assert.strictEqual(i.counts, undefined));
  assert.ok(text.includes('"<5"'));
  assert.ok(!/"patient"|"patient_id"|"counts"/.test(text) && !/pp\d\d/.test(text));
  assert.ok(r.results.anomaly.rare.items.every((i) => i.masked === true && i.n === null));
});

test('owner only: another user sees nothing, and cannot cancel; progress reports n of N while it runs and a partial holds counts', async () => {
  const reg = createJobs(), seen = [];
  const j = start(reg, { source: source(() => { const s = reg.get(j.id, 'sita@example.org'); seen.push([s.step, s.done, s.total, s.partial]); }) });
  assert.strictEqual(reg.get(j.id, 'someone@else.org'), null);
  assert.strictEqual(reg.cancel(j.id, 'someone@else.org'), null);
  await j.done;
  assert.ok(seen.length > 0 && seen.every(([step, d, t]) => step === 'discover' && d >= 1 && t === 5));
  assert.ok(seen.some(([, , , p]) => p && p.groups_total === 3 && Number.isInteger(p.tests)));
  assert.strictEqual(reg.get(j.id, 'sita@example.org').state, 'done');
});

test('cancel in the middle: the job is cancelled, no result, finishRun is never called, the run stays unfinished', async () => {
  const reg = createJobs(); let n = 0;
  const j = start(reg, { source: source(() => { if (++n === 3) reg.cancel(j.id, 'sita@example.org'); }) });
  await j.done;
  const s = reg.get(j.id, 'sita@example.org');
  assert.deepStrictEqual([s.state, s.result, j.db.log], ['cancelled', null, ['INSERT']]);
});

test('a failing source fails the job with a plain code and no message; a refused run (bad batch id or params) is BAD_RUN; neither finishes the run', async () => {
  const reg = createJobs(), logged = [];
  const j = start(reg, { source: { ...source(), pairCounts: async () => { throw new Error('secret value pp01 8.2'); } }, logger: { error: (...a) => logged.push(a.join(' ')) } });
  await j.done;
  const s = reg.get(j.id, 'sita@example.org');
  assert.deepStrictEqual([s.state, s.error, j.db.log], ['failed', 'DISCOVERY_FAILED', ['INSERT']]);
  assert.ok(!logged.join('').includes('secret'));
  const k = start(reg, { params: { kinds: ['association'] } });
  await k.done;
  assert.deepStrictEqual([reg.get(k.id, 'sita@example.org').state, reg.get(k.id, 'sita@example.org').error, k.db.log], ['failed', 'BAD_RUN', []]);
});

test('a cancel before the work starts stops before the record is written', async () => {
  const reg = createJobs(), p = params(), db = fakeDb(), id = reg.create({ owner: 'sita@example.org', kind: 'discovery', steps: JOB_STEPS, total: 5 });
  reg.cancel(id, 'sita@example.org');
  await runDiscovery({ registry: reg, id, db, run: RUN, params: p, source: source(), logger: quiet });
  assert.deepStrictEqual(db.log, []);
});

test('progress inside a group: the partial names the group and says pairs done of pairs total, ends at the full count, and holds counts and a group word only', async () => {
  const reg = createJobs(), seen = [], real = reg.partial;
  reg.partial = (id, m) => { seen.push(m); return real(id, m); };   // the registry still checks every payload
  const j = start(reg);
  await j.done;
  const assoc = seen.filter((m) => m.group === 'association' && m.pairs_total);
  assert.ok(assoc.length > 0);
  const last = assoc[assoc.length - 1];
  assert.strictEqual(last.pairs_done, last.pairs_total);
  assert.ok(assoc.every((m) => m.pairs_done <= m.pairs_total));
  assert.ok(seen.some((m) => m.group === 'sequence'));
  assert.strictEqual(reg.get(j.id, 'sita@example.org').state, 'done');
});
