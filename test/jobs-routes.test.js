// Row PJ3 tests: job routes. Run: node --test test/jobs-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { createJobs } = require('../jobs');
const { register } = require('../jobs-routes');
const { createApp } = require('../server');
const { auth, audit } = require('../security');

const quiet = { log() {}, warn() {}, error() {} };

async function withRoutes(fn, { email = 'a@example.org' } = {}) {
  const app = express();
  app.use((req, res, next) => { if (email) req.user = { email, role: 'user' }; next(); });
  const jobs = createJobs();
  register(app, { jobs, logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (method, p) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method }); return { status: r.status, json: await r.json(), cc: r.headers.get('cache-control') }; };
  try { await fn(call, jobs); } finally { srv.close(); }
}

test('the owner reads progress, the partial and the result; nothing is cached', async () => {
  await withRoutes(async (call, jobs) => {
    const id = jobs.create({ owner: 'a@example.org', kind: 'cascade-test', steps: ['load', 'count'], total: 4 });
    jobs.progress(id, { done: 1, step: 'count' });
    jobs.partial(id, { patients: 12 });
    let r = await call('GET', `/api/jobs/${id}`);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.cc, 'no-store');
    assert.deepStrictEqual([r.json.job.state, r.json.job.done, r.json.job.total, r.json.job.step, r.json.job.result], ['running', 1, 4, 'count', null]);
    assert.deepStrictEqual(r.json.job.partial, { patients: 12 });
    jobs.finish(id, { patients: 40 });
    r = await call('GET', `/api/jobs/${id}`);
    assert.deepStrictEqual([r.json.job.state, r.json.job.result], ['done', { patients: 40 }]);
  });
});

test("another user's job is a 404, the same as an unknown id, for read and cancel", async () => {
  await withRoutes(async (call, jobs) => {
    const id = jobs.create({ owner: 'other@example.org', kind: 'cascade-test', steps: ['load'], total: 2 });
    for (const [m, p] of [['GET', `/api/jobs/${id}`], ['POST', `/api/jobs/${id}/cancel`], ['GET', '/api/jobs/not-an-id'], ['POST', '/api/jobs/not-an-id/cancel']]) {
      const r = await call(m, p);
      assert.deepStrictEqual([r.status, r.json.code], [404, 'NO_JOB'], `${m} ${p}`);
    }
    assert.strictEqual(jobs.get(id, 'other@example.org').state, 'running', 'the other job was not touched');
  });
});

test('cancel stops a running job; an id from before a restart is lost; no user is refused', async () => {
  await withRoutes(async (call, jobs) => {
    const id = jobs.create({ owner: 'a@example.org', kind: 'cascade-test', steps: ['load'], total: 2 });
    const r = await call('POST', `/api/jobs/${id}/cancel`);
    assert.deepStrictEqual([r.status, r.json.job.state], [200, 'cancelled']);
    assert.strictEqual(jobs.shouldStop(id), true);
    assert.strictEqual((await call('GET', '/api/jobs/ffffffff-0123456789abcdef')).json.job.state, 'lost');
  });
  await withRoutes(async (call) => {
    assert.deepStrictEqual((await call('GET', '/api/jobs/ffffffff-0123456789abcdef')).status, 403);
    assert.strictEqual((await call('POST', '/api/jobs/ffffffff-0123456789abcdef/cancel')).status, 403);
  }, { email: null });
});

test('signed out is refused by the gate, and the registry is shared through app.locals.jobs', async () => {
  const app = createApp({ env: {}, auditStore: { async init() {}, async append() {} }, logger: quiet });
  assert.ok(app.locals.jobs && typeof app.locals.jobs.create === 'function');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const base = `http://127.0.0.1:${srv.address().port}`;
    assert.strictEqual((await fetch(`${base}/api/jobs/ffffffff-0123456789abcdef`)).status, 401);
    assert.strictEqual((await fetch(`${base}/api/jobs/ffffffff-0123456789abcdef/cancel`, { method: 'POST' })).status, 401);
  } finally { srv.close(); }
});

test('every signed-in role may read and cancel its own jobs; both routes are audited without a body', () => {
  const { requiredPermission } = auth.pure;
  assert.strictEqual(requiredPermission('GET', '/api/jobs/abc'), 'app:access');
  assert.strictEqual(requiredPermission('POST', '/api/jobs/abc/cancel'), 'app:access');
  const v = audit.pure.classify('GET', '/api/jobs/abcd1234-0123456789abcdef');
  assert.deepStrictEqual([v.action, v.category, v.target, v.opts.throttle], ['job.view', 'pattern', 'abcd1234-0123456789abcdef', 30000]);
  const c = audit.pure.classify('POST', '/api/jobs/abcd1234-0123456789abcdef/cancel');
  assert.deepStrictEqual([c.action, c.category, c.target], ['job.cancel', 'pattern', 'abcd1234-0123456789abcdef']);
});

test('the audit entry holds counts only: no partial, no result', async () => {
  const rows = [];
  const app = express();
  const rec = audit.pure; assert.ok(rec);
  // the route sets req.auditDetails; check its keys and values directly
  app.use((req, res, next) => { req.user = { email: 'a@example.org' }; res.on('finish', () => rows.push(req.auditDetails)); next(); });
  const jobs = createJobs();
  register(app, { jobs, logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    const id = jobs.create({ owner: 'a@example.org', kind: 'cascade-test', steps: ['load'], total: 3 });
    jobs.partial(id, { patients: 7 });
    await fetch(`http://127.0.0.1:${srv.address().port}/api/jobs/${id}`);
  } finally { srv.close(); }
  assert.deepStrictEqual(rows[0], { kind: 'cascade-test', state: 'running', step: 'load', done: 0, total: 3 });
});
