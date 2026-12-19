// Row O6f tests: the numeric kind through POST /api/discover (targets.numeric, units, refusals, masked result, audit) and NO_DRILLDOWN. Fake pools, the real makeRunSource in between.
// Run: node --test test/discover-routes-numeric.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const D = require('../discover-routes');
const J = require('../jobs-routes');
const quiet = { log() {}, warn() {}, error() {} };
const el = (code) => ({ system: 'S', code });
const DICT = ['dm2', 'hba1c', 'weight'].map((code) => ({ resource: 'Any', system: 'S', code, display: '', count: 60, patients: 40 }));
const ROW = { n_patients: 70, n_pairs: 40, only_a: 10, only_b: 10, neither: 10, pearson_r: 0.72, spearman_r: 0.7 };
const readDb = () => { const seen = []; return { seen, async query(text, values) { seen.push({ text, values }); if (/pg_class/.test(text)) return { rows: [{ batch: 'demo' }] }; if (/GROUP BY resource/.test(text)) return { rows: DICT }; return { rows: [ROW] }; } }; };
const ownerPool = () => { const log = []; return { log, query: async (sql, v) => { log.push(sql.split(' ')[0]); return sql.startsWith('INSERT')
  ? { rows: [{ id: '4', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] }] }
  : { rows: [{ id: '4', kind: 'discovery', batches: ['demo'], dataset_version: [], algorithm: 'x', algo_version: '1', params: {}, n_tests: v[1], started_at: new Date(0), finished_at: new Date(1), run_by: 'sita@example.org' }] }; } }; };
async function withApp(fn) {
  const db = readDb(), pool = ownerPool(), app = express(), audits = [];
  app.use((req, res, next) => { req.user = { email: 'sita@example.org', role: 'user' }; res.on('finish', () => audits.push(req.auditDetails)); next(); });
  D.register(app, { getReadonly: () => db, getPool: () => pool, logger: quiet, version: async () => ({ batch: 'demo', counts: {}, hash: 'h' }) });
  J.register(app, { logger: quiet });
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  const call = async (method, p, body) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const until = async (id) => { for (let i = 0; i < 600; i++) { const r = await call('GET', `/api/jobs/${id}`); if (r.json.job.state !== 'running') return r.json.job; await new Promise((x) => setTimeout(x, 5)); } throw new Error('job did not finish'); };
  try { await fn({ call, until, db, pool, audits }); } finally { srv.close(); }
}
const OK = { batch: 'demo', kinds: ['numeric'], params: { numeric: { unit_a: '%', unit_b: 'kg' } }, targets: { numeric: [{ anchor: el('dm2'), a: el('hba1c'), b: el('weight') }] } };

test('O6f: a numeric run starts as a job, reads with SELECT only (units and codes as values), ends masked; the audit holds batch, kinds, demo_values only', async () => {
  await withApp(async ({ call, until, db, pool, audits }) => {
    const r = await call('POST', '/api/discover', OK);
    assert.strictEqual(r.status, 202);
    const job = await until(r.json.job_id);
    assert.deepStrictEqual([job.state, job.done, job.total, job.result.kinds, job.result.results.numeric.kind, job.result.n_tests], ['done', 3, 3, ['numeric'], 'numeric', 1]);
    assert.strictEqual(job.result.results.numeric.items[0].status, 'supported');
    const q = db.seen.filter((x) => /cce_demo/.test(x.text));
    assert.ok(q.length >= 1 && q.every((x) => /^\s*(SELECT|WITH)/i.test(x.text) && Array.isArray(x.values) && !x.text.includes("'hba1c'") && !x.text.includes("'%'")) && q.some((x) => x.values.includes('%')));
    assert.deepStrictEqual(pool.log, ['INSERT', 'UPDATE']);
    assert.deepStrictEqual(audits[0], { batch: 'demo', kinds: ['numeric'], demo_values: true });
  });
});

test('O6f: refused before any job: no targets, a stray or half target, a missing unit, stray numeric targets', async () => {
  await withApp(async ({ call, pool }) => {
    const bad = async (body, re) => { const r = await call('POST', '/api/discover', body); assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_RUN'], JSON.stringify(body)); assert.match(r.json.error, re); };
    await bad({ ...OK, targets: {} }, /targets.numeric/);
    await bad({ ...OK, targets: { numeric: [{ anchor: el('dm2'), a: el('hba1c') }] } }, /targets.numeric\[0\].b/);
    await bad({ ...OK, targets: { numeric: [{ anchor: el('dm2'), a: { ...el('x'), value_rule: {} }, b: el('weight') }] } }, /system and code/);
    await bad({ ...OK, params: { numeric: { unit_a: '%' } } }, /unit_b is required/);
    await bad({ batch: 'demo', kinds: ['association'], params: {}, targets: OK.targets }, /not in this run/);
    assert.deepStrictEqual(pool.log, []);
  });
});

test('O6f: numeric has no drill-down (counts only)', async () => {
  await withApp(async ({ call }) => {
    const r = await call('POST', '/api/discover/records', { batch: 'demo', kind: 'numeric', pair: { a: el('a'), b: el('b') } });
    assert.strictEqual(r.status, 400); assert.ok(['NO_DRILLDOWN', 'BAD_RECORDS'].includes(r.json.code), r.json.code);
  });
});
