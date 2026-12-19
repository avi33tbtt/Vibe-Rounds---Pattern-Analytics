// Row PJ6 tests: POST /api/cascade/test/start runs the cascade test as a job. Run: node --test test/cascade-job.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { generate } = require('../tools/make-flagship');
const { bucketOf } = require('../chunked');
const { createJobs } = require('../jobs');
const C = require('../cascade-routes');
const J = require('../jobs-routes');
const P = require('../populations-routes');
const { requiredPermission } = require('../security').auth.pure;
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
const HYP = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 600 };
const quiet = { log() {}, warn() {}, error() {} };

function fromBundle(name) {
  const events = [], patients = [];
  for (const { resource: r } of generate()[name].bundle.entry) {
    if (r.resourceType === 'Patient') patients.push({ id: r.id, birth: r.birthDate, gender: r.gender || null });
    if (r.resourceType === 'Condition') { const t = r.onsetDateTime || null; events.push({ patient: r.subject.reference.slice(8), resource: 'Condition', system: S, code: r.code.coding[0].code, t, t_precision: t ? (t.length === 10 ? 'day' : 'month') : null, value_num: null, unit: null, status: 'active' }); }
    if (r.resourceType === 'Encounter') events.push({ patient: r.subject.reference.slice(8), resource: 'Encounter', system: null, code: null, t: r.period.start, t_precision: 'day', value_num: null, unit: null, status: 'finished' });
  }
  return { events, patients };
}
// read-only stand-in: the batch list, and each bucket query answered with that bucket's share. `gate` can hold a bucket query open.
function fakeDb(name, { gate } = {}) {
  const d = fromBundle(name), seen = [];
  return { seen, async query(sql, params) {
    seen.push({ sql, params });
    if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] };
    if (gate) await gate(sql, params);
    const keep = (id) => !params || params.length !== 2 || bucketOf(id, params[0]) === params[1];
    return { rows: /cce_/.test(sql) ? d.events.filter((e) => keep(e.patient)) : d.patients.filter((p) => keep(p.id)) };
  } };
}
async function withApp(db, fn, { email = 'a@example.org', pool = null } = {}) {
  const app = express();
  app.use((req, res, next) => { if (email) req.user = { email, role: 'user' }; next(); });
  C.register(app, { getReadonly: () => db, getPool: () => pool, logger: quiet });
  J.register(app, { logger: quiet });
  P.register(app, { logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (method, p, body) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  const until = async (id, ok) => { for (let i = 0; i < 400; i++) { const r = await call('GET', `/api/jobs/${id}`); if (ok(r.json.job)) return r.json.job; await new Promise((x) => setTimeout(x, 5)); } throw new Error('job did not reach the state'); };
  try { await fn(call, until, app); } finally { srv.close(); }
}

test('start answers 202 with a job id; the job reads bucket by bucket and ends with the same masked answer as one whole-batch answer', async () => {
  const db = fakeDb('A');
  await withApp(db, async (call, until) => {
    const whole = fromBundle('A'), want0 = C.answer(whole.events, whole.patients, HYP);   // the answer from every event at once
    const r = await call('POST', '/api/cascade/test/start', { batch: 'demo', hypothesis: HYP });
    assert.strictEqual(r.status, 202);
    assert.deepStrictEqual(Object.keys(r.json).sort(), ['job_id', 'success']);
    const job = await until(r.json.job_id, (j) => j.state !== 'running');
    assert.strictEqual(job.state, 'done');
    const { batch, ...result } = job.result, want = want0;
    assert.strictEqual(batch, 'demo');
    assert.deepStrictEqual(result, want);                                 // same counts, same states, same strata, same masking
    assert.strictEqual(job.done, job.total);
    assert.ok(!JSON.stringify(job).includes('"p1"') && !/patient_id/.test(JSON.stringify(job.result)));
    const buckets = db.seen.filter((c) => /cce_demo/.test(c.sql) && c.params);
    assert.strictEqual(buckets.length, 16);                               // one events read per bucket
    assert.ok(db.seen.every((c) => /^\s*SELECT/i.test(c.sql)));
  });
});

test('progress shows the load step with n of N while buckets are read, and cancel stops the reading', async () => {
  let open, reads = 0;
  const held = new Promise((r) => { open = r; });
  const db = fakeDb('A', { gate: async (sql) => { if (/cce_demo/.test(sql) && ++reads === 3) await held; } });
  await withApp(db, async (call, until) => {
    const { json } = await call('POST', '/api/cascade/test/start', { batch: 'demo', hypothesis: HYP });
    const mid = await until(json.job_id, (j) => j.done === 2);
    assert.deepStrictEqual([mid.state, mid.step, mid.done, mid.total, mid.result], ['running', 'load', 2, 17, null]);
    const c = await call('POST', `/api/jobs/${json.job_id}/cancel`);
    assert.strictEqual(c.json.job.state, 'cancelled');
    open();
    await new Promise((x) => setTimeout(x, 60));
    assert.strictEqual((await call('GET', `/api/jobs/${json.job_id}`)).json.job.state, 'cancelled');
    assert.ok(reads <= 4, `reading stopped after the cancel (${reads} bucket reads)`);
  });
});

test('refusals: no user 403, bad batch or hypothesis 400 before SQL, unknown batch 404, no database 503, too many jobs 429', async () => {
  const db = fakeDb('A');
  await withApp(db, async (call) => assert.strictEqual((await call('POST', '/api/cascade/test/start', { batch: 'demo', hypothesis: HYP })).json.code, 'NO_USER'), { email: null });
  await withApp(null, async (call) => assert.strictEqual((await call('POST', '/api/cascade/test/start', { batch: 'demo', hypothesis: HYP })).status, 503));
  await withApp(db, async (call, until, app) => {
    assert.strictEqual((await call('POST', '/api/cascade/test/start', { batch: 'x;drop', hypothesis: HYP })).json.code, 'BAD_BATCH');
    assert.strictEqual((await call('POST', '/api/cascade/test/start', { batch: 'demo', hypothesis: { steps: [] } })).json.code, 'BAD_HYPOTHESIS');
    assert.strictEqual((await call('POST', '/api/cascade/test/start', { batch: 'other', hypothesis: HYP })).status, 404);
    assert.strictEqual(db.seen.filter((c) => !/pg_class/.test(c.sql)).length, 0, 'nothing but the batch list was read');
    app.locals.jobs = createJobs({ maxRunningPerOwner: 0 });
    assert.deepStrictEqual((await call('POST', '/api/cascade/test/start', { batch: 'demo', hypothesis: HYP })).json.code, 'TOO_MANY_JOBS');
  });
});

test('a failing read fails the job with a safe code, never the message', async () => {
  const db = fakeDb('A', { gate: async (sql) => { if (/cce_demo/.test(sql)) throw new Error('patient p7 HbA1c 9.1'); } });
  await withApp(db, async (call, until) => {
    const { json } = await call('POST', '/api/cascade/test/start', { batch: 'demo', hypothesis: HYP });
    const job = await until(json.job_id, (j) => j.state !== 'running');
    assert.deepStrictEqual([job.state, job.error, job.result], ['failed', 'CASCADE_FAILED', null]);
    assert.ok(!JSON.stringify(job).includes('p7'));
  });
});

test('populations busy(): true for the batch while the job runs, false before and after', async () => {
  let open;
  const held = new Promise((r) => { open = r; });
  const db = fakeDb('A', { gate: async (sql) => { if (/cce_demo/.test(sql)) await held; } });
  await withApp(db, async (call, until, app) => {
    const busy = (b) => { const m = app.locals.busyBatches; return !!m && b.some((x) => m.get(x) > 0); };
    assert.strictEqual(busy(['demo']), false);
    const { json } = await call('POST', '/api/cascade/test/start', { batch: 'demo', hypothesis: HYP });
    assert.strictEqual(busy(['demo']), true);
    assert.strictEqual(busy(['other']), false);
    open();
    await until(json.job_id, (j) => j.state === 'done');
    await new Promise((x) => setTimeout(x, 10));
    assert.strictEqual(busy(['demo']), false);
  });
});

test('the start route needs patterns:run; the sync route is gone', () => {
  assert.strictEqual(requiredPermission('POST', '/api/cascade/test/start'), 'patterns:run');
  assert.notStrictEqual(requiredPermission('POST', '/api/cascade/test'), 'patterns:run');
});

// Row PJ12b: the example patients as a job, same bucketed read as the test.
test('examples/start: 202, a cascade-examples job, the same examples as one whole-batch call, capped, no ids, only reads', async () => {
  const db = fakeDb('A'), whole = fromBundle('A');
  await withApp(db, async (call, until) => {
    const r = await call('POST', '/api/cascade/examples/start', { batch: 'demo', hypothesis: HYP });
    assert.strictEqual(r.status, 202);
    assert.deepStrictEqual(Object.keys(r.json).sort(), ['job_id', 'success']);
    const job = await until(r.json.job_id, (j) => j.state !== 'running');
    assert.strictEqual(job.kind, 'cascade-examples'); assert.strictEqual(job.state, 'done');
    const { batch, ...result } = job.result;
    assert.strictEqual(batch, 'demo');
    assert.deepStrictEqual(result, C.examples(whole.events, whole.patients, HYP));
    assert.strictEqual(result.groups.supporting.length, C.EXAMPLE_CAP);
    assert.ok(!/\"[ab]0\d\d\"|38341003/.test(JSON.stringify(job)), 'no patient id or code');
    assert.strictEqual(db.seen.filter((c) => /cce_demo/.test(c.sql) && c.params).length, 16);
    assert.ok(db.seen.every((c) => /^\s*SELECT/i.test(c.sql)));
  });
});

test('examples/start with all: true lists every patient of each group (up to ALL_CAP), with totals, the same fields and no ids; the short list is unchanged', async () => {
  const db = fakeDb('A'), whole = fromBundle('A');
  await withApp(db, async (call, until) => {
    const r = await call('POST', '/api/cascade/examples/start', { batch: 'demo', hypothesis: HYP, all: true });
    assert.strictEqual(r.status, 202);
    const job = await until(r.json.job_id, (j) => j.state !== 'running');
    assert.strictEqual(job.state, 'done');
    const { batch, ...result } = job.result;
    assert.deepStrictEqual(result, C.examples(whole.events, whole.patients, HYP, { all: true }));
    assert.strictEqual(result.all, true); assert.strictEqual(result.cap, C.ALL_CAP);
    for (const g of ['supporting', 'contradicting', 'incomplete']) assert.strictEqual(result.groups[g].length, Math.min(result.totals[g], C.ALL_CAP), g);
    assert.ok(result.totals.supporting > C.EXAMPLE_CAP, 'the flagship batch has more than 5 supporting patients, so all shows more than the short list');
    assert.deepStrictEqual(Object.keys(result.groups.supporting[0]).sort(), ['class', 'steps', 'stopped_at']);
    assert.ok(!/\"[ab]0\d\d\"|38341003/.test(JSON.stringify(job)), 'no patient id or code');
    const short = C.examples(whole.events, whole.patients, HYP);
    assert.strictEqual(short.all, false); assert.strictEqual(short.groups.supporting.length, C.EXAMPLE_CAP); assert.deepStrictEqual(short.totals, result.totals);
    const off = await call('POST', '/api/cascade/examples/start', { batch: 'demo', hypothesis: HYP, all: 'yes' });   // only the boolean true counts
    const job2 = await until(off.json.job_id, (j) => j.state !== 'running');
    assert.strictEqual(job2.result.all, false);
  });
});

test('examples/start: refuses like the test route: no user 403, bad batch 400, bad hypothesis 400, unknown batch 404, no database 503', async () => {
  await withApp(fakeDb('A'), async (call) => {
    assert.strictEqual((await call('POST', '/api/cascade/examples/start', { batch: 'x;drop', hypothesis: HYP })).json.code, 'BAD_BATCH');
    assert.strictEqual((await call('POST', '/api/cascade/examples/start', { batch: 'demo', hypothesis: { steps: [] } })).json.code, 'BAD_HYPOTHESIS');
    assert.strictEqual((await call('POST', '/api/cascade/examples/start', { batch: 'other', hypothesis: HYP })).status, 404);
  });
  await withApp(fakeDb('A'), async (call) => assert.strictEqual((await call('POST', '/api/cascade/examples/start', { batch: 'demo', hypothesis: HYP })).json.code, 'NO_USER'), { email: null });
  await withApp(null, async (call) => assert.strictEqual((await call('POST', '/api/cascade/examples/start', { batch: 'demo', hypothesis: HYP })).status, 503));
});

test('examples/start needs patterns:examples (admin only), like the examples route', () => {
  assert.strictEqual(requiredPermission('POST', '/api/cascade/examples/start'), 'patterns:examples');
  assert.strictEqual(requiredPermission('POST', '/api/cascade/examples/start/'), 'patterns:examples');
});

// Row PJ12d: Save as Draft as a job: the test is rerun, then saveDraft runs in the last step with the owner pool and the signed-in user.
function fakePool() {
  const log = [];
  const client = { query: async (sql, params) => { log.push({ sql, params }); return { rows: /^SELECT current_version/.test(sql) ? [] : [{ id: /INSERT INTO pa_pattern \(/.test(sql) ? 'PAT-000001' : 7 }] }; }, release() {} };
  return { log, pool: { connect: async () => client } };
}

test('save/start: 202, a cascade-save job with a save step, the saved ids in the result, the user from the session, statistics never taken from the client', async () => {
  const fp = fakePool(), db = fakeDb('A');
  await withApp(db, async (call, until) => {
    const r = await call('POST', '/api/cascade/save/start', { batch: 'demo', hypothesis: HYP, title: 'My draft', stats: { fake: true } });
    assert.strictEqual(r.status, 202);
    assert.deepStrictEqual(Object.keys(r.json).sort(), ['job_id', 'success']);
    const job = await until(r.json.job_id, (j) => j.state !== 'running');
    assert.strictEqual(job.kind, 'cascade-save'); assert.strictEqual(job.state, 'done');
    assert.deepStrictEqual(job.result.saved, { id: 'PAT-000001', version: 1, new_version: true, evidence_id: '7' });
    assert.strictEqual(job.result.answer_state.state, 'found');
    assert.deepStrictEqual(C.SAVE_STEPS, ['load', 'analyze', 'save']);
    const sent = fp.log.map((c) => c.sql.split(' ').slice(0, 3).join(' '));
    assert.deepStrictEqual(sent, ['BEGIN', 'INSERT INTO pa_pattern', 'INSERT INTO pa_pattern_version', 'INSERT INTO pa_evidence', 'COMMIT']);
    assert.ok(fp.log.some((c) => (c.params || []).includes('a@example.org')), 'the signed-in user is the author');
    assert.ok(!JSON.stringify(fp.log).includes('fake'), 'the client statistics are not stored');
    assert.ok(db.seen.every((c) => /^\s*SELECT/i.test(c.sql)), 'the read-only connection only read');
  }, { pool: fp.pool });
});

test('save/start refuses without a user (403) or without the owner pool (503), and writes nothing', async () => {
  const fp = fakePool();
  await withApp(fakeDb('A'), async (call) => assert.strictEqual((await call('POST', '/api/cascade/save/start', { batch: 'demo', hypothesis: HYP })).json.code, 'NO_USER'), { email: null, pool: fp.pool });
  await withApp(fakeDb('A'), async (call) => assert.strictEqual((await call('POST', '/api/cascade/save/start', { batch: 'demo', hypothesis: HYP })).status, 503));
  await withApp(fakeDb('A'), async (call) => assert.strictEqual((await call('POST', '/api/cascade/save/start', { batch: 'x;drop', hypothesis: HYP })).json.code, 'BAD_BATCH'), { pool: fp.pool });
  assert.deepStrictEqual(fp.log, []);
});

test('save/start: an unknown pattern or a bad candidate ends the job with a plain code and commits nothing; a database error is CASCADE_FAILED without its message', async () => {
  const fp = fakePool();
  await withApp(fakeDb('A'), async (call, until) => {
    const a = await call('POST', '/api/cascade/save/start', { batch: 'demo', hypothesis: HYP, pattern_id: 'PAT-000099' });
    const ja = await until(a.json.job_id, (j) => j.state !== 'running');
    assert.deepStrictEqual([ja.state, ja.error], ['failed', 'NO_PATTERN']);
    const b = await call('POST', '/api/cascade/save/start', { batch: 'demo', hypothesis: HYP, title: '   ' });
    const jb = await until(b.json.job_id, (j) => j.state !== 'running');
    assert.deepStrictEqual([jb.state, jb.error], ['failed', 'BAD_SAVE']);
    assert.ok(!fp.log.some((c) => c.sql === 'COMMIT'));
  }, { pool: fp.pool });
  const down = { connect: async () => { throw new Error('db down: secret-host'); } };
  await withApp(fakeDb('A'), async (call, until) => {
    const r = await call('POST', '/api/cascade/save/start', { batch: 'demo', hypothesis: HYP });
    const j = await until(r.json.job_id, (x) => x.state !== 'running');
    assert.deepStrictEqual([j.state, j.error], ['failed', 'CASCADE_FAILED']);
    assert.ok(!JSON.stringify(j).includes('secret-host'));
  }, { pool: down });
});

test('save/start needs patterns:run, and the sync save route is gone', () => {
  assert.strictEqual(requiredPermission('POST', '/api/cascade/save/start'), 'patterns:run');
  assert.notStrictEqual(requiredPermission('POST', '/api/cascade/save'), 'patterns:run');
});

test('a failed job logs the error name and where it happened, never the message', async () => {
  const lines = [];
  const logger = { log() {}, warn() {}, error: (...a) => lines.push(a.join(' ')) };
  const boom = { query: async (sql) => { if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] }; const e = new TypeError('secret-patient-value is not a function'); throw e; } };
  const app = express();
  app.use((req, res, next) => { req.user = { email: 'a@example.org', role: 'user' }; next(); });
  C.register(app, { getReadonly: () => boom, logger });
  J.register(app, { logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const r = await (await fetch(`${base}/api/cascade/test/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ batch: 'demo', hypothesis: HYP }) })).json();
    let j; for (let i = 0; i < 200; i++) { j = (await (await fetch(`${base}/api/jobs/${r.job_id}`)).json()).job; if (j.state !== 'running') break; await new Promise((x) => setTimeout(x, 5)); }
    assert.deepStrictEqual([j.state, j.error], ['failed', 'CASCADE_FAILED']);
  } finally { srv.close(); }
  const line = lines.find((l) => /Cascade test job failed/.test(l));
  assert.ok(line && /TypeError/.test(line) && /cascade-test\.js:\d+:\d+/.test(line), line);
  assert.ok(!/secret-patient-value/.test(line), 'the message is not logged');
});

test('report/start: 202, a cascade-report job, HTML of the same masked answer, no ids or codes, only reads (row N9b)', async () => {
  const db = fakeDb('A');
  await withApp(db, async (call, until) => {
    const r = await call('POST', '/api/cascade/report/start', { batch: 'demo', hypothesis: HYP });
    assert.strictEqual(r.status, 202);
    assert.deepStrictEqual(Object.keys(r.json).sort(), ['job_id', 'success']);
    const job = await until(r.json.job_id, (j) => j.state !== 'running');
    assert.strictEqual(job.kind, 'cascade-report'); assert.strictEqual(job.state, 'done');
    assert.strictEqual(job.result.batch, 'demo');
    assert.match(job.result.html, /^<!doctype html>/); assert.match(job.result.html, /Tested question: report/);
    assert.ok(!/\b[ab]0\d\d\b/.test(job.result.html), 'no patient id');   // the definition's own codes are shown
    assert.ok(db.seen.every((c) => /^\s*SELECT/i.test(c.sql)));
  });
});

test('report/start refuses like the test route: bad batch 400, bad hypothesis 400, no user 403, no database 503', async () => {
  await withApp(fakeDb('A'), async (call) => {
    assert.strictEqual((await call('POST', '/api/cascade/report/start', { batch: 'x;drop', hypothesis: HYP })).json.code, 'BAD_BATCH');
    assert.strictEqual((await call('POST', '/api/cascade/report/start', { batch: 'demo', hypothesis: { steps: [] } })).json.code, 'BAD_HYPOTHESIS');
  });
  await withApp(fakeDb('A'), async (call) => assert.strictEqual((await call('POST', '/api/cascade/report/start', { batch: 'demo', hypothesis: HYP })).json.code, 'NO_USER'), { email: null });
  await withApp(null, async (call) => assert.strictEqual((await call('POST', '/api/cascade/report/start', { batch: 'demo', hypothesis: HYP })).status, 503));
});

// ---- row N10: rerun a saved definition on a second batch ----
const { validateHypothesis } = require('../cascade-def');
function rerunPool({ baseBatch = 'first', rows = true } = {}) {
  const first = fromBundle('A'), stats = { ...C.answer(first.events, first.patients, HYP), batch: baseBatch }, inserts = [], def = validateHypothesis(HYP).definition;
  const pool = {
    inserts, stats,
    async query(sql) {
      if (!rows) return { rows: [] };
      if (/FROM pa_pattern WHERE/.test(sql)) return { rows: [{ id: 'PAT-000001', kind: 'hypothesis', current_version: 1 }] };
      if (/FROM pa_pattern_version/.test(sql)) return { rows: [{ version: 1, definition: def, definition_hash: 'h', title: 't' }] };
      return { rows: [{ id: '7', version: 1, stats }] };
    },
    async connect() {
      return { release() {}, async query(sql, params) {
        if (/^INSERT INTO pa_evidence/.test(sql)) { inserts.push(params); return { rows: [{ id: 8 }] }; }
        if (/SELECT current_version/.test(sql)) return { rows: [{ current_version: 1 }] };
        if (/SELECT version FROM pa_pattern_version/.test(sql)) return { rows: [{ version: 1 }] };
        return { rows: [] };
      } };
    }
  };
  return pool;
}

test('rerun/start: the saved definition runs on the second batch, a new result of the same version is added, both kept, and the comparison is returned', async () => {
  const pool = rerunPool(), second = fromBundle('B'), db = fakeDb('B');
  await withApp(db, async (call, until) => {
    const r = await call('POST', '/api/cascade/rerun/start', { batch: 'demo', pattern_id: 'PAT-000001', hypothesis: { steps: [] } });   // a client definition is ignored
    assert.strictEqual(r.status, 202);
    const job = await until(r.json.job_id, (j) => j.state !== 'running');
    assert.strictEqual(job.kind, 'cascade-rerun'); assert.strictEqual(job.state, 'done');
    const { saved } = job.result;
    assert.deepStrictEqual([saved.id, saved.version, saved.new_version, saved.evidence_id, saved.baseline_evidence_id], ['PAT-000001', 1, false, '8', '7']);
    assert.strictEqual(pool.inserts.length, 1, 'one new evidence row; the first is not touched');
    const kept = JSON.parse(pool.inserts[0][3]);
    assert.strictEqual(kept.batch, 'demo');
    assert.deepStrictEqual(kept.by_class, C.answer(second.events, second.patients, HYP).by_class);
    assert.deepStrictEqual(saved.comparison, C.compare(pool.stats, kept));
    assert.deepStrictEqual([saved.comparison.first.batch, saved.comparison.second.batch], ['first', 'demo']);
    assert.ok(!/\b[ab]0\d\d\b/.test(JSON.stringify(job)), 'no patient id');
    assert.ok(db.seen.every((c) => /^\s*SELECT/i.test(c.sql)));
  }, { pool });
});

test('rerun/start refuses: bad pattern 400, unknown pattern 404, same batch 400, no pool 503, no user 403', async () => {
  const run = (pool, body, opts) => withApp(fakeDb('B'), async (call) => { const r = await call('POST', '/api/cascade/rerun/start', body); run.last = r; }, { pool, ...opts });
  await run(rerunPool(), { batch: 'demo', pattern_id: 'nope' }); assert.strictEqual(run.last.json.code, 'BAD_PATTERN');
  await run(rerunPool({ rows: false }), { batch: 'demo', pattern_id: 'PAT-000009' }); assert.deepStrictEqual([run.last.status, run.last.json.code], [404, 'NO_PATTERN']);
  await run(rerunPool({ baseBatch: 'demo' }), { batch: 'demo', pattern_id: 'PAT-000001' }); assert.deepStrictEqual([run.last.status, run.last.json.code], [400, 'SAME_BATCH']);
  await run(null, { batch: 'demo', pattern_id: 'PAT-000001' }); assert.strictEqual(run.last.status, 503);
  await run(rerunPool(), { batch: 'x;drop', pattern_id: 'PAT-000001' }); assert.strictEqual(run.last.json.code, 'BAD_BATCH');
  await run(rerunPool(), { batch: 'demo', pattern_id: 'PAT-000001' }, { email: null }); assert.strictEqual(run.last.json.code, 'NO_USER');
});

test('compare: direction from the interval, size ratio, overlap; masked numbers are null, never guessed', () => {
  const ev = (batch, or, ci) => ({ batch, answer_state: { state: 'ok' }, strength: { measures: or === null ? null : { odds_ratio: or, or_ci95: ci } } });
  const same = C.compare(ev('a', 4, [2, 8]), ev('b', 6, [3, 12]));
  assert.deepStrictEqual([same.same_direction, same.size_ratio, same.ci_overlap, same.first.direction], [true, 1.5, true, 'positive']);
  const flip = C.compare(ev('a', 4, [2, 8]), ev('b', 0.2, [0.1, 0.5]));
  assert.deepStrictEqual([flip.same_direction, flip.ci_overlap, flip.second.direction], [false, false, 'negative']);
  const masked = C.compare(ev('a', 4, [2, 8]), ev('b', null));
  assert.deepStrictEqual([masked.same_direction, masked.size_ratio, masked.ci_overlap, masked.second.direction], [null, null, null, null]);
  assert.deepStrictEqual(C.compare(null, null).first, { batch: null, state: null, odds_ratio: null, or_ci95: null, direction: null });
});
