// Row C12c tests: POST /api/discover starts a discovery run as a job (202 and a job id), refuses what it cannot read, keeps the batch busy while it runs and never lets a patient id into the answer.
// Fake pools only. Run: node --test test/discover-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const fs = require('fs');
const D = require('../discover-routes');
const J = require('../jobs-routes');
const { createJobs } = require('../jobs');
const { requiredPermission } = require('../security').auth.pure;
const quiet = { log() {}, warn() {}, error() {} };
const el = (code) => ({ system: 'S', code });
const SECRET = (i) => `patient-SECRET-${i}`;
const DICT = ['a', 'b', 'c'].map((code) => ({ resource: 'Any', system: 'S', code, display: '', count: 60, patients: 40 }));
const LAB = Array.from({ length: 31 }, (_, i) => (i === 28 ? { id: SECRET(i), value: '97.5', unit: 'mg' } : i === 30 ? { id: SECRET(i), value: null, unit: null } : { id: SECRET(i), value: String(5 + (i % 5) * 0.1), unit: 'mg' }));

// read-only stand-in; `gate` holds the dictionary read open
function readDb({ gate } = {}) {
  const seen = [];
  return { seen, async query(text, values) {
    seen.push(text);
    if (/pg_class/.test(text)) return { rows: [{ batch: 'demo' }] };
    if (/GROUP BY resource/.test(text)) { if (gate) await gate(); return { rows: DICT }; }
    if (/AS id/.test(text)) return { rows: LAB.filter((_, i) => i % D.BUCKETS_FOR_TEST === values[values.length - 1]) };
    return { rows: [{ n: 100, both: 20, a_only: 10, b_only: 5, neither: 65 }] };
  } };
}
D.BUCKETS_FOR_TEST = require('../run-source').BUCKETS;
function ownerPool() {
  const log = [];
  return { log, query: async (sql, v) => {
    log.push(sql.split(' ')[0]);
    if (sql.startsWith('INSERT')) return { rows: [{ id: '3', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }] };
    return { rows: [{ id: '3', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'x', algo_version: '1', params: {}, n_tests: v[1], started_at: new Date(0), finished_at: new Date(1), run_by: 'sita@example.org' }] };
  } };
}
async function withApp({ db = readDb(), pool = ownerPool(), email = 'sita@example.org', jobs } = {}, fn) {
  const app = express(), audits = [];
  if (jobs) app.locals.jobs = jobs;
  app.use((req, res, next) => { if (email) req.user = { email, role: 'user' }; res.on('finish', () => audits.push(req.auditDetails)); next(); });
  D.register(app, { getReadonly: () => db, getPool: () => pool, logger: quiet, version: async () => ({ batch: 'demo', counts: {}, hash: 'h' }) });
  J.register(app, { logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (method, p, body, raw) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const until = async (id, ok) => { for (let i = 0; i < 600; i++) { const r = await call('GET', `/api/jobs/${id}`); if (ok(r.json.job)) return r.json.job; await new Promise((x) => setTimeout(x, 5)); } throw new Error('job did not reach the state'); };
  try { await fn({ call, until, app, db, pool, audits }); } finally { srv.close(); }
}
const OK = { batch: 'demo', kinds: ['association'], params: { association: { min_exposed: 20 } } };   // 20 is the demo value

test('start answers 202 with a job id only; the job ends done with a masked, counts-only result; the run record is written once and finished once', async () => {
  await withApp({}, async ({ call, until, app, db, pool, audits }) => {
    const r = await call('POST', '/api/discover', OK);
    assert.strictEqual(r.status, 202);
    assert.deepStrictEqual(Object.keys(r.json).sort(), ['job_id', 'success']);
    const job = await until(r.json.job_id, (j) => j.state !== 'running');
    assert.deepStrictEqual([job.state, job.result.batches, job.result.kinds, job.result.run_id, job.done, job.total], ['done', ['demo'], ['association'], '3', 3, 3]);
    assert.deepStrictEqual(pool.log, ['INSERT', 'UPDATE']);
    assert.ok(db.seen.every((t) => /^\s*(SELECT|WITH)/i.test(t)), 'the dataset is read with SELECT only');
    assert.strictEqual(app.locals.busyBatches.size, 0, 'the batch is free again');
    assert.deepStrictEqual(audits[0], { batch: 'demo', kinds: ['association'], demo_values: true });
  });
});

test('outlier run: targets reach the source, the masked result holds no patient id, no value and no median', async () => {
  await withApp({}, async ({ call, until }) => {
    const r = await call('POST', '/api/discover', { batch: 'demo', kinds: ['outlier'], params: { outlier: { kind: 'value', unit: 'mg', min_n: 20 } }, targets: { outlier: { lab: el('l') } } });
    assert.strictEqual(r.status, 202);
    const job = await until(r.json.job_id, (j) => j.state !== 'running');
    assert.strictEqual(job.state, 'done');
    const text = JSON.stringify(job);
    assert.ok(!text.includes('SECRET') && !text.includes('97.5') && !text.includes('patient-'));
    assert.deepStrictEqual([job.result.results.anomaly.outliers.masked, job.result.results.anomaly.outliers.items], [true, null]);
  });
});

test('refused before any job: typos, missing data-specific settings, missing or stray targets, bad scope, bad batch, bad JSON', async () => {
  await withApp({}, async ({ call, app }) => {
    const bad = async (body, re) => { const r = await call('POST', '/api/discover', body); assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_RUN'], JSON.stringify(body)); if (re) assert.match(r.json.error, re); };
    await bad({ ...OK, params: { association: { min_exposd: 20 } } }, /min_exposd/);
    await bad({ ...OK, kinds: [] }, /kinds/);
    await bad({ ...OK, kinds: ['nonsense'] }, /unknown kind/);
    await bad({ batch: 'demo', kinds: ['temporal'], params: { temporal: { unit: 'mg' } } }, /targets.temporal/);
    await bad({ batch: 'demo', kinds: ['outlier'], params: { outlier: { kind: 'value', unit: 'mg' } } }, /targets.outlier/);
    await bad({ batch: 'demo', kinds: ['outlier'], params: { outlier: { kind: 'interval', unit: 'days' } }, targets: { outlier: { lab: el('l') } } }, /targets.outlier.from/);
    await bad({ ...OK, targets: { rate: [{ anchor: el('a'), event: el('b') }] } }, /not in this run/);
    await bad({ batch: 'demo', kinds: ['rate'], params: {}, targets: { rate: [{ anchor: { ...el('a'), value_rule: {} }, event: el('b') }] } }, /system and code/);
    await bad({ ...OK, scope: { mode: 'some' } }, /scope.mode/);
    await bad({ ...OK, scope: { mode: 'groups', groups: [[el('a')]] } }, /2 to/);
    assert.strictEqual((await call('POST', '/api/discover', { ...OK, batch: 'x;drop' })).json.code, 'BAD_BATCH');
    assert.strictEqual((await call('POST', '/api/discover', { ...OK, batch: 'other' })).json.code, 'NO_BATCH');
    assert.strictEqual((await call('POST', '/api/discover', undefined, '{oops')).json.code, 'BAD_JSON');
    assert.ok(!app.locals.jobs || app.locals.jobs.size() === 0, 'no job was created by any refusal');
  });
});

test('no signed-in user is 403; no database is 503', async () => {
  await withApp({ email: null }, async ({ call }) => assert.deepStrictEqual([(await call('POST', '/api/discover', OK)).status, 'NO_USER'], [403, 'NO_USER']));
  await withApp({ pool: null }, async ({ call }) => assert.strictEqual((await call('POST', '/api/discover', OK)).json.code, 'NO_DATABASE'));
});

test('429 at the job limit; the batch stays busy while the run is held and is free when it ends; cancel works', async () => {
  let open; const held = new Promise((r) => { open = r; });
  await withApp({ db: readDb({ gate: () => held }), jobs: createJobs({ maxRunningPerOwner: 1 }) }, async ({ call, until, app }) => {
    const a = await call('POST', '/api/discover', OK);
    assert.strictEqual(a.status, 202);
    assert.strictEqual(app.locals.busyBatches.get('demo'), 1);
    const b = await call('POST', '/api/discover', OK);
    assert.deepStrictEqual([b.status, b.json.code], [429, 'TOO_MANY_JOBS']);
    assert.strictEqual(app.locals.busyBatches.get('demo'), 1, 'a refused start does not hold the batch');
    await call('POST', `/api/jobs/${a.json.job_id}/cancel`);
    open();
    await until(a.json.job_id, (j) => j.state !== 'running');
    for (let i = 0; i < 200 && app.locals.busyBatches.size; i++) await new Promise((x) => setTimeout(x, 5));
    assert.strictEqual(app.locals.busyBatches.size, 0);
  });
});

test('wiring: patterns:run and the pattern.run audit rule already cover the route, and server.js registers it', () => {
  assert.strictEqual(requiredPermission('POST', '/api/discover'), 'patterns:run');
  assert.strictEqual(requiredPermission('POST', '/api/discover/'), 'patterns:run');
  assert.ok(/require\('\.\/discover-routes'\)\.register\(/.test(fs.readFileSync(require.resolve('../server.js'), 'utf8')));
});
