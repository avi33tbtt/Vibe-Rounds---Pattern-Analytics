// VibeRounds Pattern Analytics: test one cascade hypothesis over one batch (row N2d, plan CS4). Pure core plus one loader.
// - runCascade(events, patients, hypothesis, opts): pure. events = rows of cce-events.js (duplicates already collapsed), patients = [{ id, birth, gender }].
//   Every patient gets one class (cascade-match.js), complete patients give the time between steps (cascade-intervals.js).
// - loadBatch(db, batch) / testBatch(db, batch, hypothesis, opts): read-only SELECTs for one checked batch suffix, then runCascade. db needs query(sql).
// Result: { total, eligible, by_class, excluded_by_reason, partial_by_stop, intervals, patients }. patients lists id, class, reason, stopped_at, step statuses and step times
// (kept for the strength and example rows later). Counts are of patients, small cells are hidden by the route that shows them (PD-10), not here.
// Self-test: node cascade-test.js --selftest
'use strict';
const { validateHypothesis } = require('./cascade-def');
const { classifyPatient, matchPatient, tally } = require('./cascade-match');
const { summarize } = require('./cascade-intervals');
const { eventsSql, eventsQuery } = require('./cce-events');
const { runChunked, DEFAULT_BUCKETS, bucketClause } = require('./chunked');
const { validSuffix } = require('./fhir-tables');

// pg returns numeric columns as strings; the matcher wants numbers (a value that is not a finite number stays null, never 0).
function normalize(row) {
  const v = row.value_num === null || row.value_num === undefined ? null : Number(row.value_num);
  return { ...row, value_num: Number.isFinite(v) ? v : null };
}

// Classify each listed patient (one row per patient). Shared by the whole run and the bucket by bucket run.
function classifyRows(events, patients, hypothesis, opts = {}) {
  const v = validateHypothesis(hypothesis);
  if (!v.ok) throw new Error(`invalid hypothesis: ${v.errors.join('; ')}`);
  if (!Array.isArray(events) || !Array.isArray(patients)) throw new Error('events and patients must be lists');
  const by = new Map();
  for (const e of events) { if (!e || e.patient === null || e.patient === undefined) continue; if (!by.has(e.patient)) by.set(e.patient, []); by.get(e.patient).push(normalize(e)); }
  const seen = new Set(), rows = [];
  for (const p of patients) {
    if (seen.has(p.id)) continue;           // one row per patient, whatever the source holds
    seen.add(p.id);
    const evs = by.get(p.id) || [];
    const c = classifyPatient(evs, hypothesis, { patient: { birth: p.birth || null, gender: p.gender || null }, indexDate: opts.indexDate });
    const m = matchPatient(evs, hypothesis);
    rows.push({ id: p.id, class: c.class, reason: c.reason, stopped_at: c.stopped_at, steps: c.steps, at: m.steps.map((s) => s.at) });
  }
  return rows;
}

// Counts and times from the patient rows. The same function ends both runs, so the answers cannot drift apart.
function summarizeRows(rows) {
  const t = tally(rows);
  const done = rows.filter((r) => r.class === 'complete');
  return {
    total: t.total, eligible: t.total - t.by_class.excluded, by_class: t.by_class, excluded_by_reason: t.excluded_by_reason, partial_by_stop: t.partial_by_stop,
    intervals: { patients: done.length, ...summarize(done.map((r) => r.at)) }, patients: rows
  };
}

function runCascade(events, patients, hypothesis, opts = {}) {
  return summarizeRows(classifyRows(events, patients, hypothesis, opts));
}

async function loadBatch(db, batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  const ev = await db.query(eventsSql(batch));
  const pt = await db.query(`SELECT patient_id::text AS id, gender, to_char(birth_date, 'YYYY-MM-DD') AS birth FROM fhir_patient_${batch}`);
  return { events: ev.rows, patients: pt.rows };
}

// One bucket of the batch: events and patients of the same patients, read-only, parameterised (PJ5). Only this bucket is in memory.
async function loadBucket(db, batch, buckets, bucket) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  const ev = eventsQuery(batch, buckets, bucket);
  const events = await db.query(ev.text, ev.params);
  const c = bucketClause('id', buckets, bucket);
  const patients = await db.query(`SELECT id, gender, birth FROM (SELECT patient_id::text AS id, gender, to_char(birth_date, 'YYYY-MM-DD') AS birth FROM fhir_patient_${batch}) p WHERE ${c.text}`, c.params);
  return { events: events.rows, patients: patients.rows };
}

// Same answer as testBatch, one patient bucket at a time: load, classify, keep only the small patient rows, free the events.
// Resolves { stopped, done, total, result } like runChunked; result is the whole answer only when stopped is false.
// opts: buckets, onProgress, shouldStop, yieldTurn (chunked.js), indexDate.
async function testBatchChunked(db, batch, hypothesis, opts = {}) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  const v = validateHypothesis(hypothesis);
  if (!v.ok) throw new Error(`invalid hypothesis: ${v.errors.join('; ')}`);
  const buckets = opts.buckets === undefined ? DEFAULT_BUCKETS : opts.buckets;
  const r = await runChunked({
    buckets, onProgress: opts.onProgress, shouldStop: opts.shouldStop, yieldTurn: opts.yieldTurn,
    merge: (a, b) => (a === undefined ? b : b === undefined ? a : a.concat(b)),     // patient rows are a list, not counts
    work: async (bucket) => { const { events, patients } = await loadBucket(db, batch, buckets, bucket); return classifyRows(events, patients, hypothesis, opts); }
  });
  return { ...r, result: r.stopped ? undefined : { batch, ...summarizeRows(r.result || []) } };
}

async function testBatch(db, batch, hypothesis, opts = {}) {
  const { events, patients } = await loadBatch(db, batch);
  return { batch, ...runCascade(events, patients, hypothesis, opts) };
}

module.exports = { normalize, classifyRows, summarizeRows, runCascade, loadBatch, loadBucket, testBatch, testBatchChunked };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
  const ev = (patient, code, t) => ({ patient, resource: 'Condition', system: S, code, t, t_precision: t ? 'day' : null, value_num: null, unit: null, status: 'active' });
  const hyp = { scope: { require: [el('DM')] }, steps: [el('A'), el('B')], window: 100 };
  const events = [
    ev('p1', 'DM', '2019-01-01'), ev('p1', 'A', '2020-01-01'), ev('p1', 'B', '2020-01-31'),          // complete, 30 days
    ev('p2', 'DM', '2019-01-01'), ev('p2', 'A', '2020-01-01'), ev('p2', 'B', '2020-03-01'),          // complete, 60 days (2020 is a leap year)
    ev('p3', 'DM', '2019-01-01'), ev('p3', 'A', '2020-01-01'), ev('p3', 'X', '2021-01-01'),          // followed a year, no B: partial
    ev('p4', 'DM', '2019-01-01'), ev('p4', 'X', '2021-01-01'),                                      // no step 1
    ev('p5', 'A', '2020-01-01')                                                                     // not in the cohort
  ];
  const r = runCascade(events, ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id) => ({ id })), hyp);
  assert.strictEqual(r.total, 6);
  assert.deepStrictEqual([r.by_class.complete, r.by_class.partial, r.by_class.no_first_step, r.by_class.excluded], [2, 1, 1, 2]);
  assert.deepStrictEqual(r.excluded_by_reason, { cohort_missing: 2 });                // p5 lacks the cohort element, p6 has no events at all
  assert.strictEqual(r.eligible, 4);
  assert.deepStrictEqual(r.partial_by_stop, { 1: 1 });
  assert.strictEqual(r.intervals.patients, 2);
  assert.deepStrictEqual([r.intervals.gaps[0].median, r.intervals.gaps[0].q1, r.intervals.gaps[0].q3], [45, 37.5, 52.5]);   // 30 and 60
  assert.strictEqual(r.patients.length, 6);
  // one row per patient even if listed twice; string numbers from pg become numbers
  assert.strictEqual(runCascade(events, [{ id: 'p1' }, { id: 'p1' }], hyp).total, 1);
  assert.strictEqual(normalize({ value_num: '5.5' }).value_num, 5.5); assert.strictEqual(normalize({ value_num: null }).value_num, null);
  assert.throws(() => runCascade(events, [], { steps: [] }), /invalid hypothesis/);
  // loader: only a checked batch suffix reaches SQL, and only SELECTs are sent
  const sent = [];
  const fake = { query: async (sql) => { sent.push(sql); return { rows: [] }; } };
  testBatch(fake, 'demo', hyp).then((out) => {
    assert.strictEqual(out.batch, 'demo'); assert.strictEqual(out.total, 0);
    assert.ok(sent.length === 2 && sent.every((s) => /^\s*SELECT/i.test(s)) && sent[1].includes('fhir_patient_demo'));
    return testBatch(fake, 'x;drop', hyp).then(() => assert.fail('bad batch accepted'), (e) => assert.match(e.message, /Invalid batch/));
  }).then(() => {
    // bucket by bucket: a fake db that holds the events and patients and answers each bucket query with the matching share
    const { bucketOf } = require('./chunked');
    const pts = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id) => ({ id }));
    const fakeDb = { query: async (sql, params) => {
      const bk = params && params.length === 2 ? params : null;
      const keep = (id) => !bk || bucketOf(id, bk[0]) === bk[1];
      if (/cce_demo/.test(sql)) return { rows: events.filter((e) => keep(e.patient)) };
      return { rows: pts.filter((p) => keep(p.id)) };
    } };
    return testBatchChunked(fakeDb, 'demo', hyp, { buckets: 4 }).then((out) => {
      assert.strictEqual(out.stopped, false); assert.strictEqual(out.done, 4);
      assert.deepStrictEqual(out.result.by_class, r.by_class); assert.strictEqual(out.result.total, 6);
      assert.deepStrictEqual(out.result.intervals.gaps[0].median, 45);
      assert.deepStrictEqual(out.result.patients.map((p) => p.id).sort(), pts.map((p) => p.id));
      return testBatchChunked(fakeDb, 'demo', hyp, { buckets: 4, shouldStop: () => true });
    }).then((out) => { assert.strictEqual(out.stopped, true); assert.strictEqual(out.result, undefined); });
  }).then(() => console.log('cascade-test.js selftest: ok')).catch((e) => { console.error(e); process.exit(1); });
}
