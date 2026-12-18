// Row N4 tests: the cascade test answer, now read through POST /api/cascade/test/start (PJ12a). Run: node --test test/cascade-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../server');
const { generate } = require('../tools/make-flagship');
const R = require('../cascade-routes');
const C = R;
const express = require('express');
const { bucketOf } = require('../chunked');
const J = require('../jobs-routes');
const P = require('../populations-routes');
const X = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'flagship', 'expected.json'), 'utf8'));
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
// a read-only database stand-in: the batch list, and each bucket query (params: buckets, bucket) answered with that bucket's share; records every statement
function fakeDb(name) {
  const d = fromBundle(name), seen = [];
  return { seen, query: async (sql, params) => {
    seen.push(sql);
    if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] };
    const keep = (id) => !params || params.length !== 2 || bucketOf(id, params[0]) === params[1];
    return { rows: /fhir_patient_/.test(sql) ? d.patients.filter((p) => keep(p.id)) : d.events.filter((e) => keep(e.patient)) };
  } };
}
async function withApp(db, env, fn, details) {
  const audit = [];
  let app;
  if (env.AUTH_DISABLED) {
    // Jobs need a signed-in user, and AUTH_DISABLED sets none, so this app signs one in. Sign-in and the permission and audit
    // rules for the route are tested in route-permissions and audit-rules; the audit entry is rebuilt here from req.auditDetails.
    app = express();
    app.use((req, res, next) => { req.user = { email: 'a@example.org', role: 'user' }; res.on('finish', () => { if (req.auditDetails) audit.push({ action: 'cascade.test.start', details: req.auditDetails }); }); next(); });
    C.register(app, { getReadonly: () => db, logger: quiet }); J.register(app, { logger: quiet }); P.register(app, { logger: quiet });
  } else {
    app = createApp({ env, auditStore: { async init() {}, async append(e) { audit.push(e); } }, logger: quiet });
    app.locals.readonly = db;
  }
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  // start the job, wait for it, and hand back what the old sync route sent: 200 and the answer, or the refusal as it came
  const post = async (body, raw) => {
    const r = await fetch(`${base}/api/cascade/test/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw || JSON.stringify(body) });
    const json = await r.json();
    if (r.status !== 202) return { status: r.status, json };
    for (let n = 0; n < 600; n++) {
      const j = (await (await fetch(`${base}/api/jobs/${json.job_id}`)).json()).job;
      if (j.state === 'done') return { status: 200, json: { success: true, ...j.result } };
      if (j.state !== 'running' && j.state !== 'queued') return { status: 500, json: j };
      await new Promise((x) => setTimeout(x, 5));
    }
    throw new Error('the job did not finish');
  };
  try { await fn(post, audit); } finally { srv.close(); }
}
const ON = { AUTH_DISABLED: 'true' };

test('signed out is refused; no database is 503; bad input is 400 and never reaches SQL', async () => {
  const db = fakeDb('A');
  await withApp(db, {}, async (post) => assert.strictEqual((await post({ batch: 'demo', hypothesis: HYP })).status, 401));
  await withApp(null, ON, async (post) => assert.strictEqual((await post({ batch: 'demo', hypothesis: HYP })).status, 503));
  await withApp(db, ON, async (post) => {
    assert.strictEqual((await post({ batch: 'x;drop', hypothesis: HYP })).json.code, 'BAD_BATCH');
    assert.strictEqual((await post({ batch: 'demo', hypothesis: { steps: [] } })).json.code, 'BAD_HYPOTHESIS');
    assert.strictEqual((await post(null, '{not json')).json.code, 'BAD_JSON');
    assert.strictEqual((await post({ batch: 'other', hypothesis: HYP })).status, 404);
    assert.ok(db.seen.every((s) => /pg_class/.test(s)), 'only the batch list was read before the batch was accepted');
  });
});

test('A: the answer carries the planted counts, only reads, and holds no patient id', async () => {
  const db = fakeDb('A'), f = X.A.flagship_dm2_repeated_htn_then_ckd;
  await withApp(db, ON, async (post, audit) => {
    const r = await post({ batch: 'demo', hypothesis: HYP });
    assert.strictEqual(r.status, 200); const j = r.json;
    assert.strictEqual(j.label, 'pre-specified'); assert.strictEqual(j.total, 200);
    assert.strictEqual(j.by_class.complete, f.table.a_and_b - f.ckd_onset_month_only);
    assert.strictEqual(j.by_class.alternative_order, '<5');                 // 0 is under 5: hidden
    assert.strictEqual(j.by_class.not_followed_up, '<5');                   // 4 planted
    assert.deepStrictEqual(j.strength.table, { a: 24, b: 6, c: 6, d: 46 });
    assert.strictEqual(j.answer_state.state, 'found');
    assert.strictEqual(j.intervals.gaps[0].median, f.lag_days_median_day_precision);
    assert.strictEqual(j.alternative_orders.length, 2); assert.strictEqual(j.alternative_orders[1].by_class.complete, '<5');
    assert.ok(db.seen.every((s) => /^\s*SELECT/i.test(s)));
    assert.ok(!/"a0\d\d"|"b0\d\d"/.test(JSON.stringify(j)), 'no patient id in the answer');
    assert.ok(!JSON.stringify(j).includes('patients":['), 'no per-patient list');
    assert.match(j.hypothesis_hash, /^[0-9a-f]{16,}$/);
    // the audit entry names the batch, the hash and counts, never the hypothesis body
    const e = audit.find((x) => x.action === 'cascade.test.start');
    assert.ok(e, 'audited'); assert.strictEqual(e.details.batch, 'demo'); assert.strictEqual(e.details.hypothesis_hash, j.hypothesis_hash);
    assert.ok(!JSON.stringify(e).includes('38341003'), 'no codes in the audit entry');
  });
});

test('small cells: time summaries and measures are withheld under 5, counts show <5', () => {
  const { events, patients } = fromBundle('A');
  const few = patients.filter((p, i) => i < 12);                           // a handful of patients: everything is a small cell
  const out = R.answer(events, few, HYP);
  assert.strictEqual(out.intervals.gaps[0].median, null);
  assert.strictEqual(out.strength.measures, null);
  assert.ok(Object.values(out.by_class).every((v) => v === '<5' || v >= 5));
});

test('examples job: admin only, capped, dates and classes without ids, audited with counts only (PJ12c)', async () => {
  const { auth } = require('../security');
  const { can } = auth, { requiredPermission } = auth.pure;
  const needed = requiredPermission('POST', '/api/cascade/examples/start');
  assert.ok(can({ role: 'admin' }, needed) && !can({ role: 'reviewer' }, needed) && !can(null, needed));
  assert.notStrictEqual(requiredPermission('POST', '/api/cascade/examples'), needed, 'the sync route is gone');
  // AUTH_DISABLED sets no user and jobs need one, so this app signs one in; the sign-in, permission and audit rules are checked above and in
  // route-permissions and audit-rules. The audit entry is rebuilt here from req.auditDetails.
  const audit = [], app = express();
  app.use((req, res, next) => { req.user = { email: 'a@example.org', role: 'admin' }; res.on('finish', () => { if (req.auditDetails) audit.push({ action: 'cascade.examples.start', details: req.auditDetails }); }); next(); });
  C.register(app, { getReadonly: () => fakeDb('A'), logger: quiet }); J.register(app, { logger: quiet }); P.register(app, { logger: quiet });
  const closed = createApp({ env: {}, auditStore: { async init() {}, async append() {} }, logger: quiet });
  closed.locals.readonly = fakeDb('A');
  const call = async (a) => {
    const srv = a.listen(0, '127.0.0.1');
    await new Promise((r) => srv.once('listening', r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
      const r = await fetch(`${base}/api/cascade/examples/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ batch: 'demo', hypothesis: HYP }) });
      const json = await r.json();
      if (r.status !== 202) return { status: r.status, json };
      for (let n = 0; n < 600; n++) {
        const j = (await (await fetch(`${base}/api/jobs/${json.job_id}`)).json()).job;
        if (j.state === 'done') return { status: 200, json: { success: true, ...j.result } };
        if (j.state !== 'running' && j.state !== 'queued') return { status: 500, json: j };
        await new Promise((x) => setTimeout(x, 5));
      }
      throw new Error('the job did not finish');
    } finally { srv.close(); }
  };
  assert.strictEqual((await call(closed)).status, 401);
  const r = await call(app);
  assert.strictEqual(r.status, 200);
  const g = r.json.groups;
  assert.strictEqual(g.supporting.length, R.EXAMPLE_CAP); assert.strictEqual(g.contradicting.length, R.EXAMPLE_CAP);
  assert.ok(g.supporting.every((p) => p.class === 'complete' && p.steps.every((x) => x && x.date)));
  assert.ok(g.contradicting.every((p) => p.class === 'partial'));
  assert.ok(!/"[ab]0\d\d"|38341003/.test(JSON.stringify(r.json)), 'no patient id or code');
  const e = audit.find((x) => x.action === 'cascade.examples.start');
  assert.ok(e, 'audited'); assert.strictEqual(e.details.batch, 'demo'); assert.strictEqual(e.details.steps, 2);
  assert.ok(!/\d{4}-\d{2}-\d{2}|38341003/.test(JSON.stringify(e.details)), 'no dates or codes in the audit entry');
});
