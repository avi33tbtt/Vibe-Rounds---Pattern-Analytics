// Row N4 tests: POST /api/cascade/test. Run: node --test test/cascade-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../server');
const { generate } = require('../tools/make-flagship');
const R = require('../cascade-routes');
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
// a read-only database stand-in that answers the three queries the route makes and records every statement
function fakeDb(name) {
  const d = fromBundle(name), seen = [];
  return { seen, query: async (sql) => { seen.push(sql); return /pg_class/.test(sql) ? { rows: [{ batch: 'demo' }] } : /fhir_patient_/.test(sql) ? { rows: d.patients } : { rows: d.events }; } };
}
async function withApp(db, env, fn, details) {
  const audit = [];
  const app = createApp({ env, auditStore: { async init() {}, async append(e) { audit.push(e); } }, logger: quiet });
  app.locals.readonly = db;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const post = async (body, raw) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/cascade/test`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw || JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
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
    const e = audit.find((x) => x.action === 'cascade.test');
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

test('examples: admin only, capped, dates and classes without ids, audited with counts only', async () => {
  const { auth } = require('../security');
  const { can } = auth, { requiredPermission } = auth.pure;
  const needed = requiredPermission('POST', '/api/cascade/examples');
  assert.ok(can({ role: 'admin' }, needed) && !can({ role: 'reviewer' }, needed) && !can(null, needed));
  const audit = [], app = createApp({ env: ON, auditStore: { async init() {}, async append(e) { audit.push(e); } }, logger: quiet });
  const closed = createApp({ env: {}, auditStore: { async init() {}, async append() {} }, logger: quiet });
  app.locals.readonly = closed.locals.readonly = fakeDb('A');
  const call = async (a) => {
    const srv = a.listen(0, '127.0.0.1');
    await new Promise((r) => srv.once('listening', r));
    try {
      const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/cascade/examples`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ batch: 'demo', hypothesis: HYP }) });
      return { status: r.status, json: await r.json() };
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
  const e = audit.find((x) => x.action === 'cascade.examples');
  assert.deepStrictEqual([e.details.shown_supporting, e.details.shown_contradicting, e.details.shown_incomplete], [5, 5, g.incomplete.length]);
  assert.ok(!/\d{4}-\d{2}-\d{2}|38341003/.test(JSON.stringify(e.details)), 'no dates or codes in the audit entry');
});
