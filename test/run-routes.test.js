// Row C12d tests: listRuns and GET /api/runs, GET /api/runs/:id (read-only, stored records only, no results). Fake pool. Run: node --test test/run-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const D = require('../discover-routes');
const { listRuns, getRun, MAX_RUNS } = require('../run');
const { requiredPermission } = require('../security').auth.pure;
const { audit } = require('../security.js');
const quiet = { log() {}, warn() {}, error() {} };
const row = (id, by = 'sita@example.org') => ({ id: String(id), kind: 'discovery', batches: ['demo'], dataset_version: [{ batch: 'demo', hash: 'h' }], algorithm: 'pattern-discovery', algo_version: '1', params: { kinds: ['association'], params: { association: {} }, demo_values: true, changed: [] }, n_tests: id === 3 ? null : 6, started_at: new Date(1000 * id), finished_at: id === 3 ? null : new Date(1000 * id + 1), run_by: by });
function pool(rows = [row(1), row(2, 'ravi@example.org'), row(3)]) {
  const calls = [];
  return { calls, query: async (sql, v) => {
    calls.push({ sql, v });
    if (/ORDER BY started_at DESC, id DESC LIMIT/.test(sql)) return { rows: [...rows].sort((a, b) => b.started_at - a.started_at || Number(b.id) - Number(a.id)).slice(0, v[0]) };
    return { rows: rows.filter((r) => r.id === v[0]) };
  } };
}
async function withApp(db, fn) {
  const app = express(), audits = [];
  app.use((req, res, next) => { req.user = { email: 'sita@example.org' }; res.on('finish', () => audits.push(req.auditDetails)); next(); });
  D.registerRuns(app, { getPool: () => db, logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const get = async (p) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`); return { status: r.status, json: await r.json() }; };
  try { await fn(get, audits); } finally { srv.close(); }
}

test('listRuns: newest first, who ran it, limit checked and sent as a value; one SELECT, no write', async () => {
  const db = pool(), runs = await listRuns(db, { limit: 2 });
  assert.deepStrictEqual([runs.map((r) => r.id), runs.map((r) => r.run_by), db.calls.length, db.calls[0].v], [['3', '2'], ['sita@example.org', 'ravi@example.org'], 1, [2]]);
  assert.ok(/^\s*SELECT/i.test(db.calls[0].sql) && !/INSERT|UPDATE|DELETE/i.test(db.calls[0].sql));
  assert.strictEqual((await listRuns(db)).length, 3);
  assert.strictEqual(db.calls[1].v[0], 20);
  for (const limit of [0, -1, 1.5, '5', MAX_RUNS + 1, null]) await assert.rejects(listRuns(db, { limit }), /limit must be/);
});

test('GET /api/runs: the list, newest first, with the stored fields and no result; limit refused when it is not a whole number in range', async () => {
  await withApp(pool(), async (get, audits) => {
    const r = await get('/api/runs?limit=2');
    assert.deepStrictEqual([r.status, r.json.runs.map((x) => x.id)], [200, ['3', '2']]);
    assert.deepStrictEqual(Object.keys(r.json.runs[0]).sort(), ['algo_version', 'algorithm', 'batches', 'dataset_version', 'finished', 'finished_at', 'id', 'kind', 'n_tests', 'params', 'run_by', 'started_at']);
    assert.ok(!JSON.stringify(r.json).includes('result'));
    assert.deepStrictEqual(audits[0], { count: 2 });
    for (const q of ['limit=0', 'limit=101', 'limit=abc', 'limit=-1', 'limit=1&limit=2', 'limit=2&x=1', 'limit=1.5']) assert.strictEqual((await get(`/api/runs?${q}`)).json.code, 'BAD_LIMIT', q);
    assert.strictEqual((await get('/api/runs')).json.runs.length, 3);
  });
});

test('GET /api/runs/:id: one stored record; an unfinished run says so; unknown or malformed ids are 404; no database is 503; a failure gives a plain code', async () => {
  await withApp(pool(), async (get, audits) => {
    const a = await get('/api/runs/2'), b = await get('/api/runs/3');
    assert.deepStrictEqual([a.status, a.json.run.id, a.json.run.n_tests, a.json.run.finished, b.json.run.finished, b.json.run.n_tests], [200, '2', 6, true, false, null]);
    assert.deepStrictEqual(audits.slice(0, 2), [{ run_id: '2', finished: true }, { run_id: '3', finished: false }]);
    for (const id of ['9', '0', 'abc', '01', '1;drop']) assert.strictEqual((await get(`/api/runs/${id}`)).json.code, 'NO_RUN', id);
  });
  await withApp(null, async (get) => { assert.strictEqual((await get('/api/runs')).json.code, 'NO_DATABASE'); assert.strictEqual((await get('/api/runs/1')).json.code, 'NO_DATABASE'); });
  await withApp({ query: async () => { throw new Error('secret detail'); } }, async (get) => { const r = await get('/api/runs'); assert.deepStrictEqual([r.status, r.json.code, JSON.stringify(r.json).includes('secret')], [500, 'RUN_FAILED', false]); });
});

test('permission is the base app:access, the reads are audited (run.list, run.view) with the id as target, and server.js registers them', () => {
  for (const p of ['/api/runs', '/api/runs/3']) assert.strictEqual(requiredPermission('GET', p), 'app:access');
  assert.strictEqual(audit.pure.classify('GET', '/api/runs').action, 'run.list');
  const v = audit.pure.classify('GET', '/api/runs/3');
  assert.deepStrictEqual([v.action, v.category], ['run.view', 'pattern']);
  assert.ok(/registerRuns\(app/.test(require('fs').readFileSync(require.resolve('../server.js'), 'utf8')));
});
