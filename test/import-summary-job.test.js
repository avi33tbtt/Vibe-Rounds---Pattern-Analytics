// Row PJ8 tests: after an import the batch summaries are refreshed as a job. Run: node --test test/import-summary-job.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { register } = require('../import-routes');
const J = require('../jobs-routes');
const { createJobs } = require('../jobs');
const bundle = require('./fixtures/bundles/pt-dm2-a.json');
const quiet = { log() {}, warn() {}, error() {} };
const good = { batchId: 'Demo 1', attested: true, bundle };

// owner pool: records every statement; read-only pool: every read is empty. `gate` can hold a read open.
function pools({ gate, failRead } = {}) {
  const sent = [], reads = [], writes = [];
  const owner = {
    async connect() { return { async query(sql) { sent.push(sql); return { rows: [] }; }, release() {} }; },
    async query(sql, params) { writes.push({ sql, params }); return { rows: [{ computed_at: 't' }] }; }
  };
  const readonly = { async query(sql) { reads.push(sql); if (failRead) throw new Error('patient p7 HbA1c 9.1'); if (gate) await gate(sql); return { rows: [] }; } };
  return { owner, readonly, sent, reads, writes };
}
async function withApp(p, fn, { email = 'a@example.org', readonly = p.readonly } = {}) {
  const app = express();
  app.use((req, res, next) => { if (email) req.user = { email, role: 'admin' }; next(); });
  register(app, { getPool: () => p.owner, getReadonly: () => readonly, env: { IMPORT_PASSWORD: 'pw' }, logger: quiet });
  J.register(app, { logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  app.locals.port = srv.address().port;
  const url = (x) => `http://127.0.0.1:${srv.address().port}${x}`;
  const post = async () => { const r = await fetch(url('/api/import/fhir'), { method: 'POST', headers: { 'content-type': 'application/json', 'x-import-password': 'pw' }, body: JSON.stringify(good) }); return { status: r.status, json: await r.json() }; };
  const job = async (id) => (await (await fetch(url(`/api/jobs/${id}`))).json()).job;
  const until = async (id, ok) => { for (let i = 0; i < 400; i++) { const j = await job(id); if (ok(j)) return j; await new Promise((x) => setTimeout(x, 5)); } throw new Error('job did not reach the state'); };
  try { await fn({ post, job, until, app }); } finally { srv.close(); }
}

test('the import replies with a job id; the view is still built in the same transaction, before the COMMIT', async () => {
  const p = pools();
  await withApp(p, async ({ post, until }) => {
    const r = await post();
    assert.strictEqual(r.status, 200);
    assert.match(r.json.summary_job, /^[0-9a-f]{8}-[0-9a-f]{16}$/);
    const view = p.sent.findIndex((s) => /CREATE OR REPLACE VIEW/i.test(s));
    assert.ok(view > 0 && view < p.sent.indexOf('COMMIT'), 'view before commit');
    await until(r.json.summary_job, (j) => j.state !== 'running');
  });
});

test('the job refreshes dictionary, missingness and lab flags one at a time and ends done', async () => {
  const p = pools();
  await withApp(p, async ({ post, until }) => {
    const { json } = await post();
    const j = await until(json.summary_job, (x) => x.state === 'done');
    assert.deepStrictEqual([j.kind, j.done, j.total, j.result], ['batch-summary', 3, 3, { batch: 'demo_1', refreshed: 3 }]);
    const kinds = p.writes.filter((w) => /INSERT INTO batch_summary/.test(w.sql)).map((w) => w.params[1]);
    assert.deepStrictEqual(kinds, ['dictionary', 'missingness', 'lab_flags']);
    assert.ok(p.reads.every((s) => /^\s*(SELECT|WITH)/i.test(s)), 'the read-only pool only reads');
  });
});

test('the step shows which summary is being calculated, and the batch is busy until the job ends', async () => {
  let open;
  const held = new Promise((r) => { open = r; });
  const p = pools({ gate: async (sql) => { if (/FROM cce_demo_1/.test(sql)) await held; } });
  await withApp(p, async ({ post, until, app }) => {
    const { json } = await post();
    const mid = await until(json.summary_job, (j) => j.step === 'dictionary' && j.state === 'running');
    assert.deepStrictEqual([mid.done, mid.total], [0, 3]);
    assert.strictEqual(app.locals.busyBatches.get('demo_1'), 1);
    open();
    const end = await until(json.summary_job, (j) => j.state === 'done');
    assert.strictEqual(end.done, 3);
    await new Promise((x) => setTimeout(x, 10));
    assert.strictEqual(app.locals.busyBatches.has('demo_1'), false);
  });
});

test('a failing summary fails the job with a safe code; the import itself stays successful', async () => {
  const p = pools({ failRead: true });
  await withApp(p, async ({ post, until }) => {
    const r = await post();
    assert.strictEqual(r.json.success, true);
    const j = await until(r.json.summary_job, (x) => x.state !== 'running');
    assert.deepStrictEqual([j.state, j.error, j.result], ['failed', 'SUMMARY_FAILED', null]);
    assert.ok(!JSON.stringify(j).includes('p7'));
    assert.strictEqual(p.sent.at(-1), 'COMMIT');
  });
});

test('no signed-in user, no read-only pool or too many jobs: no job, the import still succeeds', async () => {
  for (const opts of [{ email: null }, { readonly: null }]) {
    const p = pools();
    await withApp(p, async ({ post }) => { const r = await post(); assert.deepStrictEqual([r.status, r.json.success, r.json.summary_job], [200, true, null]); }, opts);
  }
  const p = pools();
  await withApp(p, async ({ post, app }) => {
    app.locals.jobs = createJobs({ maxRunningPerOwner: 0 });
    const r = await post();
    assert.deepStrictEqual([r.status, r.json.summary_job], [200, null]);
  });
});

test('a cancelled summary job stops before the next summary and frees the batch', async () => {
  let open;
  const held = new Promise((r) => { open = r; });
  const p = pools({ gate: async (sql) => { if (/FROM cce_demo_1/.test(sql)) await held; } });
  await withApp(p, async ({ post, until, app }) => {
    const { json } = await post();
    await until(json.summary_job, (j) => j.step === 'dictionary' && j.state === 'running');
    const c = await (await fetch(`http://127.0.0.1:${app.locals.port}/api/jobs/${json.summary_job}/cancel`, { method: 'POST' })).json();
    assert.strictEqual(c.job.state, 'cancelled');
    open();
    await new Promise((x) => setTimeout(x, 40));
    assert.strictEqual((await until(json.summary_job, () => true)).state, 'cancelled');
    const kinds = p.writes.filter((w) => /INSERT INTO batch_summary/.test(w.sql)).map((w) => w.params[1]);
    assert.deepStrictEqual(kinds, ['dictionary'], 'the running summary finished, the next ones were not started');
    assert.strictEqual(app.locals.busyBatches.has('demo_1'), false);
  });
});
