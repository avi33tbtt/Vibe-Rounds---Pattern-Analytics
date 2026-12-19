// Row G2 tests: POST /api/revalidate starts a revalidation as a job; it appends new evidence and a pa_revalidation row per version and writes nothing else (earlier verification rows stay as they were). Fake pools only.
// Run: node --test test/revalidate-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const R = require('../revalidate-routes');
const J = require('../jobs-routes');
const { requiredPermission } = require('../security').auth.pure;
const { classify } = require('../revalidate');
const quiet = { log() {}, warn() {}, error() {} };
const SY = 'http://snomed.info/sct', E = (c) => ({ system: SY, code: c });
const PREV = { stats: { counts: { a: 30, b: 20, c: 10, d: 140 }, effect: { lift: 3 }, q: 0.001 }, stat_status: 'supported' };
const VERSIONS = { 'PAT-000001/1': { definition: { kind: 'association', a: E('A'), b: E('B') }, evidence_id: '11', ...PREV, time_summary: null },
  'PAT-000002/1': { definition: { kind: 'association', a: E('A'), b: E('C') }, evidence_id: null, stats: null, stat_status: null, time_summary: null },
  'PAT-000003/1': { definition: { kind: 'association', a: E('A'), b: E('D'), scope: { sex: 'female' } }, evidence_id: '13', ...PREV, time_summary: null } };
const readDb = () => ({ seen: [], async query(text) { this.seen.push(text); return /pg_class/.test(text) ? { rows: [{ batch: 'demo' }] } : { rows: [{ n: 500, both: 40, a_only: 10, b_only: 5, neither: 445 }] }; } });
function ownerPool({ failOn } = {}) {
  const log = [], run = (v) => ({ id: '5', kind: v[0], batches: JSON.parse(v[1]), dataset_version: JSON.parse(v[2]), algorithm: v[3], algo_version: v[4], params: JSON.parse(v[5]), n_tests: null, started_at: new Date(0), finished_at: null, run_by: v[6] });
  const query = async (sql, v) => {
    log.push({ sql: sql.replace(/\s+/g, ' ').trim(), v });
    if (failOn && sql.includes(failOn)) throw new Error('boom');
    if (/FROM pa_pattern_version/.test(sql)) return { rows: VERSIONS[`${v[0]}/${v[1]}`] ? [VERSIONS[`${v[0]}/${v[1]}`]] : [] };
    if (/^INSERT INTO pa_run/.test(sql)) return { rows: [run(v)] };
    if (/^UPDATE pa_run/.test(sql)) return { rows: [{ ...run(['revalidation', '["demo"]', '[]', 'x', '1', '{}', 'sita@example.org']), n_tests: v[1], finished_at: new Date(1) }] };
    if (/^INSERT INTO pa_evidence/.test(sql)) return { rows: [{ id: '21' }] };
    if (/^INSERT INTO pa_revalidation/.test(sql)) return { rows: [{ id: '31' }] };
    return { rows: [] };
  };
  return { log, query, connect: async () => ({ query, release() { log.push({ sql: 'RELEASE' }); } }) };
}
async function withApp({ db = readDb(), pool = ownerPool(), email = 'sita@example.org' } = {}, fn) {
  const app = express(), audits = [];
  app.use((req, res, next) => { if (email) req.user = { email, role: 'user' }; res.on('finish', () => audits.push(req.auditDetails)); next(); });
  R.register(app, { getReadonly: () => db, getPool: () => pool, logger: quiet, version: async () => ({ batch: 'demo', counts: {}, hash: 'h' }) });
  J.register(app, { logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (method, p, body) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const until = async (id) => { for (let i = 0; i < 600; i++) { const j = (await call('GET', `/api/jobs/${id}`)).json.job; if (j.state !== 'running') return j; await new Promise((x) => setTimeout(x, 5)); } throw new Error('job did not finish'); };
  try { await fn({ call, until, app, db, pool, audits }); } finally { srv.close(); }
}
const OK = { batch: 'demo', patterns: [{ pattern_id: 'PAT-000001', version: 1 }, { pattern_id: 'PAT-000002', version: 1 }, { pattern_id: 'PAT-000003', version: 1 }, { pattern_id: 'PAT-000009', version: 1 }] };

test('202 with a job id only; the job appends evidence and a comparison per version, skips what it cannot recompute, and finishes the run once', async () => {
  await withApp({}, async ({ call, until, app, pool, audits }) => {
    const r = await call('POST', '/api/revalidate', OK);
    assert.deepStrictEqual([r.status, Object.keys(r.json).sort()], [202, ['job_id', 'success']]);
    const job = await until(r.json.job_id);
    assert.deepStrictEqual([job.state, job.result.run_id, job.result.n_tests], ['done', '5', 1]);
    assert.deepStrictEqual(job.result.items, [{ pattern_id: 'PAT-000001', version: 1, classification: 'stronger_or_new_evidence', reasons: ['strength_up'], evidence_id: '21', revalidation_id: '31' }]);
    assert.deepStrictEqual(job.result.skipped.map((s) => s.code), ['no_evidence', 'unsupported_definition', 'no_version']);
    assert.ok(!JSON.stringify(job.result).includes('"delta"') && !JSON.stringify(job.result).includes('"stats"'));
    const ins = pool.log.find((c) => /^INSERT INTO pa_revalidation/.test(c.sql)), ev = pool.log.find((c) => /^INSERT INTO pa_evidence/.test(c.sql));
    assert.deepStrictEqual([ins.v[0], ins.v[1], ins.v[2], ins.v[3], ins.v[4], ins.v[6]], ['PAT-000001', 1, '11', '21', 'stronger_or_new_evidence', 'sita@example.org']);
    assert.deepStrictEqual([ev.v[0], ev.v[1], ev.v[2]], ['5', 'PAT-000001', 1]);          // the new evidence carries the revalidation run id
    assert.deepStrictEqual(audits[0], { batch: 'demo', patterns: 4 });
    assert.strictEqual(app.locals.busyBatches.size, 0, 'the batch is free again');
  });
});
test('earlier verification rows are unchanged: the only writes are pa_run, pa_evidence and pa_revalidation, and every read is a SELECT', async () => {
  await withApp({}, async ({ call, until, db, pool }) => {
    await until((await call('POST', '/api/revalidate', OK)).json.job_id);
    const writes = pool.log.filter((c) => /^(INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP)/i.test(c.sql)).map((c) => c.sql.split(' ').slice(0, 3).join(' '));
    assert.deepStrictEqual([...new Set(writes)].sort(), ['INSERT INTO pa_evidence', 'INSERT INTO pa_revalidation', 'INSERT INTO pa_run', 'UPDATE pa_run SET']);
    assert.ok(!pool.log.some((c) => /pa_review_human|pa_review_ai|UPDATE pa_pattern|pa_pattern_version (SET|VALUES)/.test(c.sql.replace(/FROM pa_pattern_version/, ''))), 'no review or pattern row is touched');
    assert.ok(db.seen.every((t) => /^\s*(SELECT|WITH)/i.test(t)), 'the dataset is read with SELECT only');
    assert.deepStrictEqual(pool.log.filter((c) => /^(BEGIN|COMMIT|ROLLBACK)$/.test(c.sql)).map((c) => c.sql), ['BEGIN', 'COMMIT']);
  });
});
test('a failed write rolls back both rows and the job fails with a short code', async () => {
  await withApp({ pool: ownerPool({ failOn: 'INSERT INTO pa_revalidation' }) }, async ({ call, until, pool }) => {
    const job = await until((await call('POST', '/api/revalidate', OK)).json.job_id);
    assert.deepStrictEqual([job.state, job.error], ['failed', 'REVALIDATION_FAILED']);
    assert.ok(pool.log.some((c) => c.sql === 'ROLLBACK') && !pool.log.some((c) => c.sql === 'COMMIT') && !pool.log.some((c) => /^UPDATE pa_run/.test(c.sql)));
  });
});
test('bad bodies, no user, unknown batch and no database are refused before any job; the permission is patterns:run', async () => {
  const one = { pattern_id: 'PAT-000001', version: 1 };
  await withApp({}, async ({ call, pool }) => {
    for (const b of [null, [], 'x', {}, { batch: 'x; DROP', patterns: [one] }, { batch: 'demo' }, { batch: 'demo', patterns: [] }, { batch: 'demo', patterns: [one, one] }, { batch: 'demo', patterns: [{ pattern_id: 'PAT-1; x', version: 1 }] },
      { batch: 'demo', patterns: [{ ...one, version: 0 }] }, { batch: 'demo', patterns: [{ ...one, extra: 1 }] }, { batch: 'demo', patterns: [one], rel_tolerance: 2 }, { batch: 'demo', patterns: [one], mask: false },
      { batch: 'demo', patterns: Array.from({ length: R.MAX_PATTERNS + 1 }, (_, i) => ({ pattern_id: `PAT-${i + 1}`, version: 1 })) }]) {
      const r = await call('POST', '/api/revalidate', b === 'x' ? '"x"' : b); assert.ok(r.status === 400 && /^BAD_(REVALIDATION|JSON)$/.test(r.json.code), JSON.stringify(b));   // null and a bare string are not JSON objects: the parser says BAD_JSON
    }
    assert.strictEqual((await call('POST', '/api/revalidate', '{bad')).json.code, 'BAD_JSON');
    assert.strictEqual((await call('POST', '/api/revalidate', { batch: 'other', patterns: [one] })).status, 404);
    assert.strictEqual(pool.log.length, 0);
  });
  await withApp({ email: null }, async ({ call }) => assert.strictEqual((await call('POST', '/api/revalidate', OK)).status, 403));
  await withApp({ pool: null }, async ({ call }) => assert.strictEqual((await call('POST', '/api/revalidate', OK)).status, 503));
  assert.strictEqual(requiredPermission('POST', '/api/revalidate'), 'patterns:run');
});
test('the stored comparison is what classify says for the two runs (same shape as saved)', async () => {
  await withApp({}, async ({ call, until, pool }) => {
    await until((await call('POST', '/api/revalidate', { batch: 'demo', patterns: [OK.patterns[0]], rel_tolerance: 0.5 })).json.job_id);
    const ins = pool.log.find((c) => /^INSERT INTO pa_revalidation/.test(c.sql)), ev = JSON.parse(pool.log.find((c) => /^INSERT INTO pa_evidence/.test(c.sql)).v[3]);
    const again = classify(PREV, { stat_status: 'supported', stats: ev }, { rel_tolerance: 0.5 });
    assert.deepStrictEqual([ins.v[4], JSON.parse(ins.v[5])], [again.classification, again.delta]);   // lift 3 to 8.9 is up well over 50 percent
  });
});

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP revalidation-schema PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');
test('PostgreSQL: pa_revalidation is append-only, pins both runs to one pattern version, and a repeat start is safe', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg'), { createSchema } = require('../schema'), s = require('../revalidation-schema').register(require('../registry-schema').register(createSchema())), pool = new Pool({ connectionString: url }), q = (sql, p) => pool.query(sql, p);
  try {
    await q('DROP TABLE IF EXISTS pa_revalidation, pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');   // throwaway database only
    await s.run(pool); await s.run(pool);
    const mk = async (n) => { const id = (await q("INSERT INTO pa_pattern (created_by, kind) VALUES ('t', 'discovered') RETURNING id")).rows[0].id; await q("INSERT INTO pa_pattern_version (pattern_id, version, definition, definition_hash, title, created_by) VALUES ($1, 1, '{}', $2, 'one', 't')", [id, String(n).repeat(64)]); return id; };
    const ev = async (p) => (await q("INSERT INTO pa_evidence (pattern_id, version, stats, stat_status) VALUES ($1, 1, '{}', 'supported') RETURNING id", [p])).rows[0].id;
    const [p1, p2] = [await mk(1), await mk(2)], [a, b, c] = [await ev(p1), await ev(p1), await ev(p2)];
    const ins = (p, f, t, k = 'weaker') => q("INSERT INTO pa_revalidation (pattern_id, version, from_evidence, to_evidence, classification, delta, created_by) VALUES ($1, 1, $2, $3, $4, '{}', 'sita') RETURNING id", [p, f, t, k]);
    assert.ok((await ins(p1, a, b)).rows[0].id);
    await assert.rejects(ins(p1, a, a), /check constraint/); await assert.rejects(ins(p1, a, b, 'maybe'), /check constraint/); await assert.rejects(ins(p1, a, c), /foreign key/);   // an evidence run of another pattern
    for (const sql of ["UPDATE pa_revalidation SET classification = 'unsupported'", 'DELETE FROM pa_revalidation', 'TRUNCATE pa_revalidation']) await assert.rejects(q(sql), /append-only/, sql);
  } finally { await pool.end(); }
});
