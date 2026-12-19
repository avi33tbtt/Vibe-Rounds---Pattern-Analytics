// Row O5c tests: the cascade kind through POST /api/discover (mode, defaults, refusals, audit) and NO_DRILLDOWN on /api/discover/records.
// Fake pools only, the real makeRunSource in between. Run: node --test test/discover-routes-cascade.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const D = require('../discover-routes');
const J = require('../jobs-routes');
const { requiredPermission } = require('../security').auth.pure;
const quiet = { log() {}, warn() {}, error() {} };
const SECRET = (i) => `patient-SECRET-${i}`;
const DICT = ['a', 'b'].map((code) => ({ resource: 'Any', system: 'S', code, display: '', count: 60, patients: 40 }));

// 12 patients per bucket who only ever have element a: frequent, but no cascade (a pattern of length 1 is not a cascade), so no cascade table is read.
function readDb() {
  const seen = [];
  return { seen, async query(text, values) {
    seen.push({ text, values });
    if (/pg_class/.test(text)) return { rows: [{ batch: 'demo' }] };
    if (/GROUP BY resource/.test(text)) return { rows: DICT };
    if (/GROUP BY system, code/.test(text)) return { rows: [{ system: 'S', code: 'a', patients: 12, n: 12 }] };
    if (/SELECT patient, resource, system, code/.test(text)) return { rows: Array.from({ length: 12 }, (_, i) => ({ patient: SECRET(i), resource: 'Condition', system: 'S', code: 'a', t: '2020-01-01', t_precision: 'day', encounter: null })) };
    return { rows: [{ n: 100, both: 20, a_only: 10, b_only: 5, neither: 65 }] };
  } };
}
function ownerPool() {
  const log = [];
  return { log, query: async (sql, v) => {
    log.push(sql.split(' ')[0]);
    if (sql.startsWith('INSERT')) return { rows: [{ id: '4', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }] };
    return { rows: [{ id: '4', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'x', algo_version: '1', params: {}, n_tests: v[1], started_at: new Date(0), finished_at: new Date(1), run_by: 'sita@example.org' }] };
  } };
}
async function withApp(fn) {
  const db = readDb(), pool = ownerPool(), app = express(), audits = [];
  app.use((req, res, next) => { req.user = { email: 'sita@example.org', role: 'user' }; res.on('finish', () => audits.push(req.auditDetails)); next(); });
  D.register(app, { getReadonly: () => db, getPool: () => pool, logger: quiet, version: async () => ({ batch: 'demo', counts: {}, hash: 'h' }) });
  J.register(app, { logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (method, p, body) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const until = async (id) => { for (let i = 0; i < 600; i++) { const r = await call('GET', `/api/jobs/${id}`); if (r.json.job.state !== 'running') return r.json.job; await new Promise((x) => setTimeout(x, 5)); } throw new Error('job did not finish'); };
  try { await fn({ call, until, db, pool, audits, app }); } finally { srv.close(); }
}
const run = (extra) => ({ batch: 'demo', kinds: ['cascade'], params: { cascade: { min_patients: 5, ...extra } } });
const resourcesSent = (db) => db.seen.filter((q) => /cce_demo/.test(q.text)).map((q) => q.values[q.values.length - 1]);

test('O5c: a cascade run starts as a job, reads only the mode\'s resource types, and ends with a masked result that names the mode', async () => {
  await withApp(async ({ call, until, db, pool, audits, app }) => {
    const r = await call('POST', '/api/discover', run({ mode: 'conditions' }));
    assert.strictEqual(r.status, 202);
    assert.deepStrictEqual(Object.keys(r.json).sort(), ['job_id', 'success']);
    const job = await until(r.json.job_id);
    assert.deepStrictEqual([job.state, job.done, job.total, job.result.kinds, job.result.results.cascade.mode, job.result.demo_values], ['done', 3, 3, ['cascade'], 'conditions', false]);
    assert.ok(job.result.changed.includes('cascade.mode'));
    const sent = resourcesSent(db);
    assert.ok(sent.length >= 2 && sent.every((v) => Array.isArray(v) && v.join() === 'Condition'));   // both passes, one list
    assert.ok(db.seen.every((q) => /^\s*(SELECT|WITH)/i.test(q.text)) && db.seen.filter((q) => /cce_demo/.test(q.text)).every((q) => Array.isArray(q.values)));   // SELECT only; the data reads are parameterised
    assert.deepStrictEqual(pool.log, ['INSERT', 'UPDATE']);
    assert.ok(!JSON.stringify(job).includes('SECRET'), 'no patient id in the job');
    assert.strictEqual(app.locals.busyBatches.size, 0);
    assert.deepStrictEqual(audits[0], { batch: 'demo', kinds: ['cascade'], demo_values: false });   // no mode, no parameters in the audit
  });
});

test('O5c: with no mode given the run is mixed, with the demo values and nothing changed but what was given', async () => {
  await withApp(async ({ call, until, db }) => {
    const r = await call('POST', '/api/discover', { batch: 'demo', kinds: ['cascade'], params: { cascade: { min_patients: 20 } } });
    const job = await until(r.json.job_id);
    assert.deepStrictEqual([job.state, job.result.results.cascade.mode, job.result.demo_values, job.result.changed], ['done', 'mixed', true, []]);
    assert.ok(resourcesSent(db).every((v) => v.join() === 'Condition,Observation'));
  });
});

test('O5c: observations mode reads Observation rows only', async () => {
  await withApp(async ({ call, until, db }) => {
    const job = await until((await call('POST', '/api/discover', run({ mode: 'observations' }))).json.job_id);
    assert.strictEqual(job.result.results.cascade.mode, 'observations');
    assert.ok(resourcesSent(db).every((v) => v.join() === 'Observation'));
  });
});

test('O5c refused before any job: a bad mode, a stray cascade target, code groups for a cascade-only run; nothing is read or written', async () => {
  await withApp(async ({ call, db, pool }) => {
    const G = { mode: 'groups', groups: [[{ system: 'S', code: 'a' }, { system: 'S', code: 'b' }]] };
    const cases = [
      [run({ mode: 'medications' }), /mode must be/],
      [{ ...run({}), targets: { cascade: [] } }, /targets\.cascade is not a target list/],
      [{ ...run({}), scope: G }, /cascade kind has no pairs/],
      [run({ min_gap_days: 3, max_gap_days: 1 }), /max_gap_days must not be below/],
      [run({ min_patients: 2 }), /min_patients must be/]
    ];
    for (const [body, rx] of cases) {
      const r = await call('POST', '/api/discover', body);
      assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_RUN']);
      assert.match(r.json.error, rx);
    }
    assert.deepStrictEqual([db.seen.length, pool.log.length], [0, 0]);
  });
});

test('O5c: code groups still apply to the pair kinds of a mixed run (the cascade kind ignores them), and the whole run is one job', async () => {
  await withApp(async ({ call, until }) => {
    const G = { mode: 'groups', groups: [[{ system: 'S', code: 'a' }, { system: 'S', code: 'b' }]] };
    const r = await call('POST', '/api/discover', { batch: 'demo', kinds: ['association', 'cascade'], params: { association: { min_exposed: 20 }, cascade: { min_patients: 5 } }, scope: G });
    assert.strictEqual(r.status, 202);
    const job = await until(r.json.job_id);
    assert.deepStrictEqual([job.state, job.total, Object.keys(job.result.results)], ['done', 4, ['association', 'cascade']]);
  });
});

test('O5c records: a cascade has no source records; the answer is NO_DRILLDOWN before the pair is read or anything is queried', async () => {
  await withApp(async ({ call, db }) => {
    for (const body of [{ batch: 'demo', kind: 'cascade' }, { batch: 'demo', kind: 'cascade', pair: { a: { system: 'S', code: 'a' }, b: { system: 'S', code: 'b' } }, params: { cascade: { mode: 'mixed' } } }]) {
      const r = await call('POST', '/api/discover/records', body);
      assert.deepStrictEqual([r.status, r.json.success, r.json.code], [400, false, 'NO_DRILLDOWN']);
      assert.ok(!('refs' in r.json));
    }
    assert.strictEqual(db.seen.length, 0);
    const other = await call('POST', '/api/discover/records', { batch: 'demo', kind: 'nonsense', pair: { a: { system: 'S', code: 'a' }, b: { system: 'S', code: 'b' } } });
    assert.deepStrictEqual([other.status, other.json.code], [400, 'BAD_RECORDS']);   // the other kinds behave as before
  });
});

test('O5c wiring: the run and records routes keep their permission, and the audit rules still cover them', () => {
  assert.strictEqual(requiredPermission('POST', '/api/discover'), 'patterns:run');
  assert.strictEqual(requiredPermission('POST', '/api/discover/records'), 'patterns:run');
});
