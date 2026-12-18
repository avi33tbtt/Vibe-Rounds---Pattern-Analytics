// Row N2d tests: one batch through matcher and intervals, checked against datasets A and B in expected.json.
// Pure part always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database). Run: node --test test/cascade-test.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const T = require('../cascade-test');
const { generate } = require('../tools/make-flagship');
const { FHIR_TABLES, ORG_TABLE, ddlFor } = require('../fhir-tables');
const { DEFS, mapResource, safeJson } = require('../fhir-map');
const { viewSql } = require('../cce');
const X = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'flagship', 'expected.json'), 'utf8'));
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
// diabetes cohort, repeated hypertension (2 episodes), then CKD within 600 days (the planted lags are 150 to 490 days)
const HYP = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 600 };
const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP cascade-test PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cascade-test.js'), '--selftest']).toString(), /selftest: ok/);
});

// planted answers shared by the pure and the database check
function check(r, name) {
  const f = X[name].flagship_dm2_repeated_htn_then_ckd, a = f.table.a_and_b, rep = a + f.table.a_only;
  assert.strictEqual(r.total, 200);
  assert.strictEqual(Object.values(r.by_class).reduce((x, y) => x + y, 0), 200);
  assert.strictEqual(r.by_class.complete, a - f.ckd_onset_month_only);
  assert.strictEqual(r.by_class.not_followed_up, f.short_follow_up_no_ckd);
  assert.strictEqual(r.by_class.partial, rep - a - f.short_follow_up_no_ckd);
  assert.strictEqual(r.by_class.no_first_step, 100 - rep - f.undated_htn_patients);
  assert.strictEqual(r.by_class.alternative_order, 0);
  assert.deepStrictEqual(r.excluded_by_reason, { cohort_missing: 100, imprecise_dates: f.ckd_onset_month_only, unusable_dates: f.undated_htn_patients });
  assert.strictEqual(r.eligible, 200 - r.by_class.excluded);
  // time from the second hypertension episode to CKD: day-precision patients only (month-only CKD dates are excluded, not guessed)
  assert.strictEqual(r.intervals.patients, f.lag_days_n_day_precision);
  assert.strictEqual(r.intervals.gaps[0].n_measured, f.lag_days_n_day_precision);
  assert.strictEqual(r.intervals.gaps[0].median, f.lag_days_median_day_precision);
  assert.strictEqual(r.intervals.span.median, f.lag_days_median_day_precision);
  const done = new Set(r.patients.filter((p) => p.class === 'complete').map((p) => p.id));
  assert.deepStrictEqual([...done].sort(), f.ckd_after_patients.filter((id) => done.has(id)).sort());   // every complete patient is a planted "CKD after" patient
}

// events and patients straight from the bundle, shaped like cce-events.js rows (Conditions and the last Encounter, which is the follow-up end)
function fromBundle(name) {
  const events = [], patients = [];
  for (const { resource: r } of generate()[name].bundle.entry) {
    if (r.resourceType === 'Patient') patients.push({ id: r.id, birth: r.birthDate, gender: r.gender || null });
    if (r.resourceType === 'Condition') { const t = r.onsetDateTime || null; events.push({ patient: r.subject.reference.slice(8), resource: 'Condition', system: S, code: r.code.coding[0].code, t, t_precision: t ? (t.length === 10 ? 'day' : 'month') : null, value_num: null, unit: null, status: 'active' }); }
    if (r.resourceType === 'Encounter') events.push({ patient: r.subject.reference.slice(8), resource: 'Encounter', system: null, code: null, t: r.period.start, t_precision: 'day', value_num: null, unit: null, status: 'finished' });
  }
  return { events, patients };
}

for (const name of ['A', 'B']) {
  test(`${name}: pure run matches the planted counts and the planted lag`, () => {
    const { events, patients } = fromBundle(name);
    check(T.runCascade(events, patients, HYP), name);
  });
}

test('a hypothesis that does not validate is refused, not run', () => {
  assert.throws(() => T.runCascade([], [], { steps: [] }), /invalid hypothesis/);
});

for (const name of ['A', 'B']) {
  test(`${name}: PostgreSQL batch run (eventsSql) matches the planted counts and lag`, { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
    const { Client } = require('pg');
    const batch = `casctest_${name.toLowerCase()}_${process.pid}`;
    const db = new Client({ connectionString: url });
    await db.connect();
    try {
      for (const sql of ddlFor(batch)) await db.query(sql);
      for (const { resource: r } of generate()[name].bundle.entry) {
        const m = mapResource(r, r.id, safeJson(r), batch);
        if (!m) continue;
        const [key, values] = m, d = DEFS[key];
        await db.query(`INSERT INTO ${d.tbl}_${batch} (${d.cols.join(', ')}) VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')})`, values);
      }
      await db.query(viewSql(batch));
      const r = await T.testBatch(db, batch, HYP);
      assert.strictEqual(r.batch, batch);
      check(r, name);
    } finally {
      await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
      for (const t of [...FHIR_TABLES.map((x) => x.tbl), ORG_TABLE]) await db.query(`DROP TABLE IF EXISTS ${t}_${batch}`);
      await db.end();
    }
  });
}

// Row PJ5: one patient bucket at a time gives the same answer as the whole batch (pure part: a fake db shares the bundle out by bucket).
const { bucketOf } = require('../chunked');
function bundleDb(name) {
  const { events, patients } = fromBundle(name);
  return { calls: [], query(sql, params) {
    this.calls.push({ sql, params });
    const bk = params && params.length === 2 ? params : null, keep = (id) => !bk || bucketOf(id, bk[0]) === bk[1];
    return Promise.resolve({ rows: /cce_/.test(sql) ? events.filter((e) => keep(e.patient)) : patients.filter((p) => keep(p.id)) });
  } };
}
const byId = (rows) => [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));

for (const name of ['A', 'B']) {
  for (const buckets of [1, 7, 16]) {
    test(`${name}: ${buckets} bucket(s) give the same answer as the whole batch`, async () => {
      const db = bundleDb(name), { events, patients } = fromBundle(name);
      const whole = T.runCascade(events, patients, HYP);
      const out = await T.testBatchChunked(db, 'demo', HYP, { buckets });
      assert.strictEqual(out.stopped, false);
      assert.deepStrictEqual([out.done, out.total], [buckets, buckets]);
      const { batch, patients: got, ...rest } = out.result, { patients: want, ...wantRest } = whole;
      assert.strictEqual(batch, 'demo');
      assert.deepStrictEqual(rest, wantRest);                       // counts, reasons, stops and times are identical
      assert.deepStrictEqual(byId(got), byId(want));
      check(out.result, name);
    });
  }
}

test('PJ5: each bucket loads only its own patients, with parameters, and nothing but SELECTs', async () => {
  const db = bundleDb('A'), sizes = [];
  await T.testBatchChunked(db, 'demo', HYP, { buckets: 4, onProgress: () => {} });
  assert.strictEqual(db.calls.length, 8);                              // two reads per bucket
  assert.ok(db.calls.every((c) => /^\s*SELECT/i.test(c.sql) && /hashtext/.test(c.sql) && c.params.length === 2 && c.params[0] === 4));
  assert.deepStrictEqual(db.calls.filter((c) => /cce_/.test(c.sql)).map((c) => c.params[1]), [0, 1, 2, 3]);
  const one = (await T.loadBucket(bundleDb('A'), 'demo', 4, 2));
  for (const p of one.patients) sizes.push(bucketOf(p.id, 4));
  assert.ok(sizes.length > 0 && sizes.every((b) => b === 2));
});

test('PJ5: progress is reported, a cancel returns no answer, a bad batch or hypothesis never reaches SQL', async () => {
  const db = bundleDb('A'), seen = [];
  await T.testBatchChunked(db, 'demo', HYP, { buckets: 3, onProgress: (p) => seen.push(p.done) });
  assert.deepStrictEqual(seen, [0, 1, 2, 3]);
  const stopped = await T.testBatchChunked(db, 'demo', HYP, { buckets: 3, shouldStop: () => true });
  assert.deepStrictEqual([stopped.stopped, stopped.result], [true, undefined]);
  const fresh = bundleDb('A');
  await assert.rejects(() => T.testBatchChunked(fresh, 'x;drop', HYP), /Invalid batch/);
  await assert.rejects(() => T.testBatchChunked(fresh, 'demo', { steps: [] }), /invalid hypothesis/);
  await assert.rejects(() => T.testBatchChunked(fresh, 'demo', HYP, { buckets: 0 }), /buckets/);
  assert.strictEqual(fresh.calls.length, 0);
});

// PostgreSQL: bucket by bucket on the flagship batch (same planted answers as the whole-batch run above)
for (const name of ['A', 'B']) {
  test(`${name}: PostgreSQL bucket by bucket matches the planted counts and lag`, { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
    const { Client } = require('pg');
    const batch = `casctestc_${name.toLowerCase()}_${process.pid}`;
    const db = new Client({ connectionString: url });
    await db.connect();
    try {
      for (const sql of ddlFor(batch)) await db.query(sql);
      for (const { resource: r } of generate()[name].bundle.entry) {
        const m = mapResource(r, r.id, safeJson(r), batch);
        if (!m) continue;
        const [key, values] = m, d = DEFS[key];
        await db.query(`INSERT INTO ${d.tbl}_${batch} (${d.cols.join(', ')}) VALUES (${values.map((_, i) => `$${i + 1}`).join(', ')})`, values);
      }
      await db.query(viewSql(batch));
      const whole = await T.testBatch(db, batch, HYP), part = await T.testBatchChunked(db, batch, HYP, { buckets: 5 });
      assert.strictEqual(part.stopped, false);
      const { patients: a, ...ra } = whole, { patients: b, ...rb } = part.result;
      assert.deepStrictEqual(rb, ra);
      assert.deepStrictEqual(byId(b), byId(a));
      check(part.result, name);
    } finally {
      await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
      for (const t of [...FHIR_TABLES.map((x) => x.tbl), ORG_TABLE]) await db.query(`DROP TABLE IF EXISTS ${t}_${batch}`);
      await db.end();
    }
  });
}
