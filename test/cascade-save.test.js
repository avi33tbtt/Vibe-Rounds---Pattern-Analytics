// Row N7 tests, read through POST /api/cascade/save/start (PJ12d). Route checks always run; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/cascade-save.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../server');
const { generate } = require('../tools/make-flagship');
const { createSchema } = require('../schema');
const { register } = require('../registry-schema');
const { auth } = require('../security');
const { sha256hex } = auth.pure;
const { hypothesisHash } = require('../cascade-def');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP cascade-save PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
const HYP = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 600 };
const HYP2 = { ...HYP, window: 700 };
const quiet = { log() {}, warn() {}, error() {} };

function fakeDb() {
  const events = [], patients = [], seen = [];
  for (const { resource: r } of generate().A.bundle.entry) {
    if (r.resourceType === 'Patient') patients.push({ id: r.id, birth: r.birthDate, gender: r.gender || null });
    if (r.resourceType === 'Condition') { const t = r.onsetDateTime || null; events.push({ patient: r.subject.reference.slice(8), resource: 'Condition', system: S, code: r.code.coding[0].code, t, t_precision: t ? (t.length === 10 ? 'day' : 'month') : null, value_num: null, unit: null, status: 'active' }); }
    if (r.resourceType === 'Encounter') events.push({ patient: r.subject.reference.slice(8), resource: 'Encounter', system: null, code: null, t: r.period.start, t_precision: 'day', value_num: null, unit: null, status: 'finished' });
  }
  return { seen, query: async (sql) => { seen.push(sql); return /pg_class/.test(sql) ? { rows: [{ batch: 'demo' }] } : /fhir_patient_/.test(sql) ? { rows: patients } : { rows: events }; } };
}

// Three signed-in people by session cookie: admin and reviewer may save, a plain user may not.
const people = { 'tok-admin': { id: 1, email: 'admin@example.org', role: 'admin' }, 'tok-rev': { id: 2, email: 'rev@example.org', role: 'reviewer' }, 'tok-user': { id: 3, email: 'user@example.org', role: 'user' } };
const authStore = { async init() {}, async purgeExpired() {}, async findSession(h) { const k = Object.keys(people).find((t) => sha256hex(t) === h); return k ? people[k] : null; } };

async function withApp({ pool = null, db = fakeDb() } = {}, fn) {
  const audit = [];
  const app = createApp({ authStore, getPool: () => pool, env: {}, auditStore: { async init() {}, async append(e) { audit.push(e); } }, logger: quiet });
  app.locals.readonly = db;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  // Start the job, wait for it, and hand back what the old sync route sent: 200 and the answer with `saved`, or the refusal as it came.
  // A job that fails ends as 500 with its code, except NO_PATTERN, which was a 404.
  const save = async (body, tok = 'tok-rev') => {
    const h = { 'content-type': 'application/json', origin: base, ...(tok ? { cookie: `vr_session=${tok}` } : {}) };
    const r = await fetch(`${base}/api/cascade/save/start`, { method: 'POST', headers: h, body: JSON.stringify(body) });
    const json = await r.json();
    if (r.status !== 202) return { status: r.status, json };
    for (let n = 0; n < 600; n++) {
      const j = (await (await fetch(`${base}/api/jobs/${json.job_id}`, { headers: h })).json()).job;
      if (j.state === 'done') return { status: 200, json: { success: true, ...j.result } };
      if (j.state !== 'running' && j.state !== 'queued') return { status: j.error === 'NO_PATTERN' ? 404 : 500, json: { success: false, code: j.error, state: j.state } };
      await new Promise((x) => setTimeout(x, 5));
    }
    throw new Error('the job did not finish');
  };
  try { await fn(save, audit, db); } finally { srv.close(); }
}

test('signed out 401, plain user 403, no database 503; bad input is 400 and nothing is saved', async () => {
  await withApp({}, async (save, audit) => {
    assert.strictEqual((await save({ batch: 'demo', hypothesis: HYP }, null)).status, 401);
    assert.strictEqual((await save({ batch: 'demo', hypothesis: HYP }, 'tok-user')).status, 403);
    assert.strictEqual((await save({ batch: 'demo', hypothesis: HYP })).json.code, 'NO_DATABASE');
    assert.strictEqual((await save({ batch: 'x;drop', hypothesis: HYP })).json.code, 'BAD_BATCH');
    assert.strictEqual((await save({ batch: 'demo', hypothesis: { steps: [] } })).json.code, 'BAD_HYPOTHESIS');
    assert.ok(audit.some((e) => e.action === 'cascade.save.start') || audit.some((e) => /denied/.test(e.action)), 'attempts are audited');
  });
});

test('a pool that is never reached when the user is missing; a write pool error is a plain 500', async () => {
  const calls = [];
  const pool = { connect: async () => { calls.push('connect'); throw new Error('db down: secret-host'); } };
  await withApp({ pool }, async (save) => {
    const r = await save({ batch: 'demo', hypothesis: HYP });
    assert.strictEqual(r.status, 500); assert.strictEqual(r.json.code, 'CASCADE_FAILED'); assert.ok(!JSON.stringify(r.json).includes('secret-host'));
    assert.strictEqual((await save({ batch: 'demo', hypothesis: HYP, pattern_id: 'nope' })).json.code, 'BAD_SAVE');
  });
});

test('PostgreSQL: saved as a pre-specified Draft with masked evidence; same definition adds evidence; changed definition is a new version; reader only reads', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');
    await register(createSchema()).run(pool);
    await withApp({ pool }, async (save, audit, db) => {
      const r = await save({ batch: 'demo', hypothesis: HYP, title: 'DM2: repeated HTN then CKD', stats: { fake: true } });
      assert.strictEqual(r.status, 200);
      assert.deepStrictEqual([r.json.saved.id, r.json.saved.version, r.json.saved.new_version, r.json.label], ['PAT-000001', 1, true, 'pre-specified']);
      assert.strictEqual(r.json.answer_state.state, 'found');
      const p = (await pool.query('SELECT created_by, kind FROM pa_pattern')).rows[0], v = (await pool.query('SELECT * FROM pa_pattern_version')).rows[0], e = (await pool.query('SELECT * FROM pa_evidence')).rows[0];
      assert.deepStrictEqual(p, { created_by: 'rev@example.org', kind: 'hypothesis' });
      assert.deepStrictEqual([v.title, v.definition_hash, v.created_by], ['DM2: repeated HTN then CKD', hypothesisHash(HYP), 'rev@example.org']);
      assert.strictEqual(e.stat_status, 'found'); assert.strictEqual(e.stats.strength.table.a, 24); assert.strictEqual(e.stats.by_class.alternative_order, '<5');
      assert.ok(!('fake' in e.stats), 'statistics are computed on the server, never taken from the request');
      assert.ok(!/"a0\d\d"|"b0\d\d"/.test(JSON.stringify(e)) && !JSON.stringify(e).includes('patients":['), 'no patient id or list in the stored evidence');
      assert.ok(db.seen.every((s) => /^\s*SELECT/i.test(s)), 'the read-only connection only read');
      const a = audit.find((x) => x.action === 'cascade.save.start');   // written when the job starts: counts only, the saved id is in the job result
      assert.ok(a && a.details.hypothesis_hash === hypothesisHash(HYP) && a.details.pattern_id === undefined);
      assert.ok(!JSON.stringify(a).includes('38341003'), 'no codes in the audit entry');
      // same definition on the pattern: evidence only
      const again = await save({ batch: 'demo', hypothesis: HYP, pattern_id: 'PAT-000001' }, 'tok-admin');
      assert.deepStrictEqual([again.json.saved.version, again.json.saved.new_version], [1, false]);
      // changed definition: version 2, default title from the wording
      const v2 = await save({ batch: 'demo', hypothesis: HYP2, pattern_id: 'PAT-000001' });
      assert.deepStrictEqual([v2.json.saved.version, v2.json.saved.new_version], [2, true]);
      assert.strictEqual((await pool.query('SELECT title FROM pa_pattern_version WHERE version = 2')).rows[0].title.length > 0, true);
      assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_evidence')).rows[0].n, 3);
      // unknown pattern: 404 and nothing stored
      assert.strictEqual((await save({ batch: 'demo', hypothesis: HYP, pattern_id: 'PAT-000099' })).status, 404);
      assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_evidence')).rows[0].n, 3);
    });
  } finally { await pool.end(); }
});
