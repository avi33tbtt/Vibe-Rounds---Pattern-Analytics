// Rows C7a, C7b, C7c, C7d, C8, C8b, C8c tests: patientWindows (windows around an anchor) and changeSummary (pre to post change, sign test), both pure; temporalQuery (aggregate SQL, fake pool; PostgreSQL part needs SMOKE_DATABASE_URL); applyTemporalCellRule (small-cell rule, PD-10). Run: node --test test/miner-temporal.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { patientWindows, changeSummary, temporalQuery, temporalSummaryOf, temporal, applyTemporalCellRule, eventWindows, eventRates, rateStatus, rateQuery, rateSummaryOf, rates, applyRateCellRule, CLASSES } = require('../miner-temporal');

const ev = (t, kind = 'onset', precision = 'day') => ({ t, kind, precision });
const lab = (t, value, kind = 'onset', precision = 'day', unit = '%') => ({ t, kind, precision, value, unit });
const P = { window_days: 30, unit: '%' };
const w = (a, v, p = P) => patientWindows(a, v, p);
const total = (r) => Object.values(r.counts).reduce((s, x) => s + x, 0) + r.unplaced;

test('values land before, on the day of, or after the anchor; the window is inclusive on both sides', () => {
  const r = w(ev('2018-06-01'), [lab('2018-05-02', 1), lab('2018-05-01', 2), lab('2018-06-01', 3), lab('2018-07-01', 4), lab('2018-07-02', 5)]);
  assert.deepStrictEqual([r.counts.pre, r.counts.at_anchor, r.counts.post, r.counts.outside], [1, 1, 1, 2]);
  assert.strictEqual(r.anchor_status, 'ok');
  assert.strictEqual(r.pre.days, 30); assert.strictEqual(r.post.days, 30);
});

test('pre is the latest value before the anchor, post the earliest after it, with distance in days', () => {
  const r = w(ev('2018-06-01'), [lab('2018-05-10', 8.5), lab('2018-05-25', 8.0), lab('2018-05-20', 8.2), lab('2018-06-20', 6.5), lab('2018-06-05', 7.0), lab('2018-06-15', 6.8)]);
  assert.deepStrictEqual(r.pre, { value: 8.0, unit: '%', days: 7, tied: false });
  assert.deepStrictEqual(r.post, { value: 7.0, unit: '%', days: 4, tied: false });
  assert.deepStrictEqual([r.counts.pre, r.counts.post], [3, 3]);   // every value in the window is counted, not only the one picked
});

test('a value on the anchor day is at_anchor, never pre or post (day precision, PD-12), even for instants hours apart', () => {
  const r = w(ev('2018-06-01'), [lab('2018-06-01T00:00:00.000Z', 1, 'onset', 'instant'), lab('2018-06-01T23:59:00.000Z', 2, 'onset', 'instant')]);
  assert.deepStrictEqual([r.counts.at_anchor, r.counts.pre, r.counts.post, r.pre, r.post], [2, 0, 0, null, null]);
  const n = w(ev('2018-06-01T23:59:00.000Z', 'onset', 'instant'), [lab('2018-06-02T00:01:00.000Z', 3, 'onset', 'instant')]);
  assert.deepStrictEqual([n.counts.post, n.post.days], [1, 1]);   // two minutes apart but two dates
});

test('same day and same time text, different values: the smaller value is taken and tied says so', () => {
  const r = w(ev('2018-06-01'), [lab('2018-05-30', 9), lab('2018-05-30', 7), lab('2018-06-03', 5), lab('2018-06-03', 6)]);
  assert.deepStrictEqual([r.pre.value, r.pre.tied, r.post.value, r.post.tied], [7, true, 5, true]);
  const instants = w(ev('2018-06-01'), [lab('2018-05-30T08:00:00.000Z', 9, 'onset', 'instant'), lab('2018-05-30T20:00:00.000Z', 7, 'onset', 'instant')]);
  assert.deepStrictEqual([instants.pre.value, instants.pre.tied], [7, false]);   // the later time on that day wins, not the smaller value
  const early = w(ev('2018-06-01'), [lab('2018-06-03T08:00:00.000Z', 4, 'onset', 'instant'), lab('2018-06-03T20:00:00.000Z', 2, 'onset', 'instant')]);
  assert.deepStrictEqual([early.post.value, early.post.tied], [4, false]);       // the earlier time on that day wins
});

test('every value is accounted for: counts and unplaced add up to the number of values', () => {
  const v = [lab('2018-05-30', 1), lab('2018-06-01', 2), lab('2018-06-02', 3), lab('2019-01-01', 4), lab('2018-06-02', null), lab('2018-06-02', 5, 'onset', 'day', 'mg/dl'), { t: null, kind: 'onset', precision: null, value: 6, unit: '%' },
    lab('2018-06-02', 7, 'effective'), lab('2018-06-02', 8, 'onset', 'month')];
  const r = w(ev('2018-06-01'), v);
  assert.deepStrictEqual(r.counts, { pre: 1, at_anchor: 1, post: 1, outside: 1, no_value: 1, unit_mismatch: 1, no_time: 1, kind_mismatch: 1, too_coarse: 1 });
  assert.strictEqual(total(r), v.length);
  assert.deepStrictEqual(Object.keys(r.counts), CLASSES);
});

test('order of checks: no_value, unit_mismatch, no_time, kind_mismatch, too_coarse, then the position', () => {
  const at = ev('2018-06-01');
  assert.strictEqual(w(at, [lab(null, null, 'effective', 'year', 'mg')]).counts.no_value, 1);
  assert.strictEqual(w(at, [lab(null, 1, 'effective', 'year', 'mg')]).counts.unit_mismatch, 1);
  assert.strictEqual(w(at, [{ t: null, kind: 'effective', precision: null, value: 1, unit: '%' }]).counts.no_time, 1);
  assert.strictEqual(w(at, [lab('2018-06-02', 1, 'effective', 'year')]).counts.kind_mismatch, 1);
  assert.strictEqual(w(at, [lab('2018-06-02', 1, 'onset', 'year')]).counts.too_coarse, 1);
  assert.strictEqual(w(at, [lab('2018-06-02', 1, 'onset', 'month')]).counts.too_coarse, 1);
});

test('units are never converted: a missing or different unit is unit_mismatch', () => {
  const r = w(ev('2018-06-01'), [lab('2018-06-02', 1, 'onset', 'day', 'mmol/mol'), lab('2018-06-02', 1, 'onset', 'day', null), lab('2018-06-02', 1, 'onset', 'day', '% '), lab('2018-06-02', 1)]);
  assert.deepStrictEqual([r.counts.unit_mismatch, r.counts.post], [3, 1]);
});

test('kinds: only equal kinds are compared unless the run lists the pair; the list is one-way and exact', () => {
  const v = [lab('2018-06-03', 1, 'effective')];
  assert.strictEqual(w(ev('2018-06-01', 'onset'), v).counts.kind_mismatch, 1);
  const allow = { ...P, allow_kind_pairs: [['onset', 'effective']] };
  assert.strictEqual(w(ev('2018-06-01', 'onset'), v, allow).counts.post, 1);
  assert.strictEqual(w(ev('2018-06-01', 'effective'), [lab('2018-06-03', 1, 'onset')], allow).counts.kind_mismatch, 1);   // the reverse pair was not listed
  assert.strictEqual(w(ev('2018-06-01', 'onset'), [lab('2018-06-03', 1, 'recorded')], allow).counts.kind_mismatch, 1);   // recorded stays apart
  assert.strictEqual(w(ev('2018-06-01', 'onset'), [lab('2018-06-03', 1, 'onset')], allow).counts.post, 1);
});

test('an unusable anchor places nothing: every value is counted as unplaced, pre and post are null', () => {
  const v = [lab('2018-05-30', 1), lab('2018-06-03', 2)];
  for (const [a, s] of [[null, 'no_anchor'], [undefined, 'no_anchor'], [{ t: null, kind: 'onset', precision: null }, 'anchor_no_time'], [ev('2018-06-01', 'onset', 'month'), 'anchor_too_coarse'], [ev('2018-01-01', 'onset', 'year'), 'anchor_too_coarse']]) {
    const r = w(a, v);
    assert.deepStrictEqual([r.anchor_status, r.unplaced, r.pre, r.post, total(r)], [s, 2, null, null, 2]);
  }
});

test('an empty series is fine; calendar edges (leap day, year end) count real days', () => {
  assert.deepStrictEqual(w(ev('2018-06-01'), []), { anchor_status: 'ok', counts: Object.fromEntries(CLASSES.map((c) => [c, 0])), unplaced: 0, pre: null, post: null });
  assert.strictEqual(w(ev('2016-03-01'), [lab('2016-02-28', 1)], { ...P, window_days: 2 }).counts.pre, 1);    // across a leap day
  assert.strictEqual(w(ev('2017-03-01'), [lab('2017-02-28', 1)], { ...P, window_days: 1 }).pre.days, 1);
  assert.strictEqual(w(ev('2018-01-01'), [lab('2017-12-31', 1)], { ...P, window_days: 1 }).counts.pre, 1);
});

test('malformed input is refused, not guessed', () => {
  const ok = [lab('2018-06-02', 1)];
  for (const p of [undefined, {}, { window_days: 0, unit: '%' }, { window_days: 1.5, unit: '%' }, { window_days: 30 }, { window_days: 30, unit: '' }, { ...P, allow_kind_pairs: 'x' }, { ...P, allow_kind_pairs: [['onset']] }, { ...P, allow_kind_pairs: [['onset', 'made-up']] }])
    assert.throws(() => patientWindows(ev('2018-06-01'), ok, p), (e) => e.code === 'invalid');
  for (const [a, v] of [['x', ok], [ev('2018-02-30'), ok], [{ t: '2018-06-01', kind: 'made-up', precision: 'day' }, ok], [ev('2018-06-01'), 'x'], [ev('2018-06-01'), [null]], [ev('2018-06-01'), [lab('2018-06-02', '7')]],
    [ev('2018-06-01'), [lab('2018-06-02', NaN)]], [ev('2018-06-01'), [lab('2018-06-02', 1, 'made-up')]], [ev('2018-06-01'), [lab('2018-06-02', 1, 'onset', 'hour')]], [ev('2018-06-01'), [lab('last week', 1)]], [null, [lab('2018-06-02', 1, 'made-up')]]])
    assert.throws(() => patientWindows(a, v, P), (e) => e.code === 'invalid');
});

test('the input is not changed and the answer is the same each time', () => {
  const a = ev('2018-06-01'), v = [lab('2018-05-30', 8), lab('2018-06-04', 7)], copy = JSON.stringify([a, v, P]);
  assert.deepStrictEqual(w(a, v), w(a, v));
  assert.strictEqual(JSON.stringify([a, v, P]), copy);
});

test('planted fixture: HbA1c around DM2 onset, kinds listed by the run; one value per patient, all in the window, none before', () => {
  const dir = path.join(__dirname, 'fixtures', 'planted');
  const X = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8')).entry.map((e) => e.resource);
  const dm2 = new Map(res.filter((r) => r.resourceType === 'Condition' && r.code.coding[0].code === X.codes.dm2.code).map((r) => [r.subject.reference, { t: r.onsetDateTime, kind: 'onset', precision: 'day' }]));
  const labs = new Map();
  for (const r of res.filter((x) => x.resourceType === 'Observation' && x.code.coding[0].code === X.association_dm2_hba1c.loinc)) {
    const k = r.subject.reference;
    if (!labs.has(k)) labs.set(k, []);
    labs.get(k).push({ t: r.effectiveDateTime, kind: 'effective', precision: r.effectiveDateTime.length === 10 ? 'day' : 'instant', value: r.valueQuantity.value, unit: r.valueQuantity.unit });
  }
  const unit = [...labs.values()][0][0].unit;
  assert.strictEqual(dm2.size, 20);
  let seen = 0;
  for (const [pt, anchor] of dm2) {
    for (const [name, p] of [['same kinds only', { window_days: 3650, unit }], ['onset to effective allowed', { window_days: 3650, unit, allow_kind_pairs: [['onset', 'effective']] }]]) {
      const r = patientWindows(anchor, labs.get(pt) || [], p);
      assert.strictEqual(total(r), (labs.get(pt) || []).length, name);
      if (name === 'same kinds only') assert.strictEqual(r.counts.kind_mismatch, (labs.get(pt) || []).length);   // nothing silently compared across kinds
      else seen += r.counts.pre + r.counts.at_anchor + r.counts.post + r.counts.outside;
    }
  }
  assert.strictEqual(seen, [...dm2.keys()].reduce((s, k) => s + (labs.get(k) || []).length, 0));
});

// ---- Row C7b: changeSummary ----
const side = (v, unit = '%') => (v === null ? null : { value: v, unit });
const pr = (a, b) => ({ pre: side(a), post: side(b) });
const U = { unit: '%' };

test('changeSummary: hand-checked change, quartiles, directions and exact sign test (9 up, 1 down)', () => {
  // changes: -1, +1, +2, +3, +4, +5, +6, +7, +8, +9  (pre 10 each, post 10 + change)
  const pairs = [-1, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => pr(10, 10 + d));
  const r = changeSummary(pairs, U);
  assert.deepStrictEqual([r.n_pairs, r.up, r.down, r.unchanged, r.n_tested, r.ties_left_out], [10, 9, 1, 0, 10, 0]);
  assert.deepStrictEqual([r.median_change, r.q1, r.q3], [4.5, 2, 7]);   // sorted halves [-1,1,2,3,4] and [5,6,7,8,9]
  assert.ok(Math.abs(r.p - 22 / 1024) < 1e-12);
  assert.deepStrictEqual([r.direction, r.p_method], ['up', 'sign_test_exact']);
});

test('changeSummary: odd count leaves the middle change out of both halves; unchanged pairs stay out of the sign test', () => {
  const r = changeSummary([pr(5, 5), pr(5, 4), pr(5, 3), pr(5, 6), pr(5, 5)], U);   // changes 0, -1, -2, +1, 0
  assert.deepStrictEqual([r.n_pairs, r.up, r.down, r.unchanged, r.n_tested, r.ties_left_out], [5, 1, 2, 2, 3, 2]);
  assert.deepStrictEqual([r.median_change, r.q1, r.q3], [0, -1.5, 0.5]);   // sorted -2,-1,0,0,1: halves [-2,-1] and [0,1]
  assert.strictEqual(r.p, 1); assert.strictEqual(r.direction, 'down');   // 1 up, 2 down, 3 tested: p = 1
  assert.strictEqual(changeSummary([pr(5, 6), pr(5, 4)], U).direction, 'balanced');
});

test('changeSummary: patients with only pre, only post or neither are counted, never dropped', () => {
  const r = changeSummary([pr(8, 7), pr(8, null), pr(8, null), pr(null, 6), pr(null, null), pr(null, null), pr(null, null)], U);
  assert.deepStrictEqual([r.n_patients, r.n_pairs, r.only_pre, r.only_post, r.neither], [7, 1, 2, 1, 3]);
  assert.strictEqual(r.n_pairs + r.only_pre + r.only_post + r.neither, r.n_patients);
  assert.deepStrictEqual([r.median_change, r.q1, r.q3], [-1, null, null]);   // one pair: no quartiles
});

test('changeSummary: no pairs, or only unchanged pairs, gives no test and no direction', () => {
  const none = changeSummary([], U);
  assert.deepStrictEqual([none.n_pairs, none.median_change, none.q1, none.q3, none.p, none.direction], [0, null, null, null, null, null]);
  const same = changeSummary([pr(7, 7), pr(6, 6)], U);
  assert.deepStrictEqual([same.n_pairs, same.unchanged, same.n_tested, same.p, same.direction, same.median_change], [2, 2, 0, null, null, 0]);
});

test('changeSummary: tolerance makes small changes unchanged; float noise alone is not a change', () => {
  assert.strictEqual(changeSummary([pr(7, 7.1)], U).unchanged, 0);   // 7.1 - 7 is 0.0999.. in floats, still a real change of 0.1
  assert.strictEqual(changeSummary([pr(0.1, 0.1 + 0.2 - 0.2)], U).unchanged, 1);
  const r = changeSummary([pr(7, 7.2), pr(7, 6.9), pr(7, 8)], { ...U, tolerance: 0.2 });
  assert.deepStrictEqual([r.unchanged, r.up, r.down], [2, 1, 0]);
});

test('changeSummary: works on what patientWindows gives, and agrees with a hand count', () => {
  const a = patientWindows(ev('2018-06-01'), [lab('2018-05-30', 8.0), lab('2018-06-05', 7.0)], P);
  const b = patientWindows(ev('2019-01-10'), [lab('2019-01-05', 9.0)], P);
  const c = patientWindows(null, [lab('2019-01-05', 9.0)], P);
  const r = changeSummary([a, b, c], U);
  assert.deepStrictEqual([r.n_patients, r.n_pairs, r.only_pre, r.neither, r.down, r.median_change], [3, 1, 1, 1, 1, -1]);
});

test('changeSummary: malformed input is refused, units are never converted', () => {
  assert.throws(() => changeSummary([pr(1, 2)], {}), { code: 'invalid' });
  assert.throws(() => changeSummary([pr(1, 2)], { unit: '%', tolerance: -1 }), { code: 'invalid' });
  assert.throws(() => changeSummary('x', U), { code: 'invalid' });
  assert.throws(() => changeSummary([null], U), { code: 'invalid' });
  assert.throws(() => changeSummary([{ pre: { value: NaN, unit: '%' }, post: null }], U), { code: 'invalid' });
  assert.throws(() => changeSummary([{ pre: { value: 8, unit: 'mmol/mol' }, post: side(7) }], U), { code: 'invalid' });
});

test('changeSummary: planted fixture, every patient is accounted for', () => {
  const dir = path.join(__dirname, 'fixtures', 'planted');
  const X = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8')).entry.map((e) => e.resource);
  const dm2 = new Map(res.filter((r) => r.resourceType === 'Condition' && r.code.coding[0].code === X.codes.dm2.code).map((r) => [r.subject.reference, { t: r.onsetDateTime, kind: 'onset', precision: 'day' }]));
  const labs = new Map();
  for (const r of res.filter((x) => x.resourceType === 'Observation' && x.code.coding[0].code === X.association_dm2_hba1c.loinc)) {
    const k = r.subject.reference;
    if (!labs.has(k)) labs.set(k, []);
    labs.get(k).push({ t: r.effectiveDateTime, kind: 'effective', precision: r.effectiveDateTime.length === 10 ? 'day' : 'instant', value: r.valueQuantity.value, unit: r.valueQuantity.unit });
  }
  const unit = [...labs.values()][0][0].unit;
  const pairs = [...dm2].map(([pt, anchor]) => patientWindows(anchor, labs.get(pt) || [], { window_days: 3650, unit, allow_kind_pairs: [['onset', 'effective']] }));
  const r = changeSummary(pairs, { unit });
  assert.strictEqual(r.n_patients, 20);
  assert.strictEqual(r.n_pairs + r.only_pre + r.only_post + r.neither, 20);
  assert.strictEqual(r.up + r.down + r.unchanged, r.n_pairs);
});

// ---- Row C7c: temporalQuery ----
const AN = { system: 'S', code: 'a' }, LB = { system: 'T', code: 'l' };
const TP = { window_days: 30, unit: '%' };
const trow = (o = {}) => ({ n_patients: 10, n_pairs: 4, only_pre: 2, only_post: 1, neither: 3, up: 1, down: 2, unchanged: 1, median_change: '-0.5', q1: '-1.25', q3: '0.5', ...o });

test('C7c: one parameterised SELECT on the batch table; codes, window, unit, kinds and tolerance are values, never text in the SQL', () => {
  const q = temporalQuery('demo_1', { system: 'http://x.org/s', code: "a'; DROP TABLE y;--" }, LB, { ...TP, allow_kind_pairs: [['onset', 'effective']], tolerance: 0.2 });
  assert.deepStrictEqual(q.values, ['http://x.org/s', "a'; DROP TABLE y;--", 'T', 'l', 30, '%', ['onset'], ['effective'], 0.2]);
  assert.ok(q.text.includes('FROM cce_demo_1') && /\$1/.test(q.text) && /\$9::float8/.test(q.text));
  assert.ok(!/INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE/i.test(q.text) && !q.text.includes('http://x.org'));
  assert.ok(q.text.trimStart().startsWith('WITH') && !q.text.includes(';'));
  assert.deepStrictEqual(temporalQuery('demo', AN, LB, TP).values.slice(6), [[], [], 0]);   // no cross-kind pair unless the run lists one
});

test('C7c: only aggregates leave the database: the answer columns are the eleven numbers, no patient, date, value or code', () => {
  const t = temporalQuery('demo', AN, LB, TP).text;
  const last = t.slice(t.lastIndexOf('SELECT (SELECT count(*) FROM pt)'));
  const cols = [...last.matchAll(/ AS (\w+)/g)].map((m) => m[1]);
  assert.deepStrictEqual(cols, ['n_patients', 'n_pairs', 'only_pre', 'only_post', 'neither', 'up', 'down', 'unchanged', 'median_change', 'q1', 'q3']);
});

test('C7c: bad batch, elements or parameters are refused before any SQL', () => {
  const bads = [() => temporalQuery('x; DROP TABLE y', AN, LB, TP), () => temporalQuery('', AN, LB, TP), () => temporalQuery('demo', null, LB, TP), () => temporalQuery('demo', AN, { system: 'T' }, TP),
    () => temporalQuery('demo', { ...AN, value_rule: { op: '>=', value: 1 } }, LB, TP), () => temporalQuery('demo', AN, { ...LB, min_episodes: 2 }, TP), () => temporalQuery('demo', AN, LB),
    () => temporalQuery('demo', AN, LB, { unit: '%' }), () => temporalQuery('demo', AN, LB, { window_days: 0, unit: '%' }), () => temporalQuery('demo', AN, LB, { window_days: 30 }),
    () => temporalQuery('demo', AN, LB, { ...TP, tolerance: -1 }), () => temporalQuery('demo', AN, LB, { ...TP, allow_kind_pairs: [['onset', 'nope']] })];
  bads.forEach((f, i) => assert.throws(f, { code: 'invalid' }, `bad case ${i}`));
});

test('C7c: temporalSummaryOf gives the changeSummary shape, text numbers from pg are read, bad rows are refused', () => {
  const r = temporalSummaryOf(trow());
  assert.deepStrictEqual([r.n_patients, r.n_pairs, r.only_pre, r.only_post, r.neither, r.up, r.down, r.unchanged, r.median_change, r.q1, r.q3], [10, 4, 2, 1, 3, 1, 2, 1, -0.5, -1.25, 0.5]);
  assert.deepStrictEqual([r.n_tested, r.ties_left_out, r.p, r.p_method, r.direction], [3, 1, 1, 'sign_test_exact', 'down']);
  const none = temporalSummaryOf(trow({ n_pairs: 0, only_pre: 0, only_post: 0, neither: 10, up: 0, down: 0, unchanged: 0, median_change: null, q1: null, q3: null }));
  assert.deepStrictEqual([none.median_change, none.p, none.direction], [null, null, null]);
  for (const o of [{ up: 2 }, { neither: 4 }, { median_change: null }, { n_pairs: '1.5' }, { q1: 'abc' }]) assert.throws(() => temporalSummaryOf(trow(o)), { code: 'invalid' });
  assert.throws(() => temporalSummaryOf(undefined), { code: 'invalid' });
});

test('C7c: temporal() sends the query with its values to the pool and checks the one row; the module has no database or file access of its own', async () => {
  let seen = null;
  const db = { query: async (text, values) => { seen = { text, values }; return { rows: [trow()] }; } };
  const r = await temporal(db, 'demo', AN, LB, TP);
  assert.strictEqual(r.n_pairs, 4); assert.strictEqual(seen.values[0], 'S');
  const src = fs.readFileSync(path.join(__dirname, '..', 'miner-temporal.js'), 'utf8');
  assert.ok(!/require\('(pg|fs|http|https|child_process)'\)|fetch\(/.test(src));
});

// PostgreSQL: needs SMOKE_DATABASE_URL (a throwaway database). The same rows go to the SQL and to patientWindows + changeSummary; the two must agree.
const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP miner-temporal PG: SMOKE_DATABASE_URL is not set, the temporal SQL was not checked on PostgreSQL.');
test('C7c on PostgreSQL: the aggregates equal patientWindows plus changeSummary over every patient', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  // [patient, element, t, kind, precision, value, unit]
  const A = (p, t, kind = 'onset', prec = 'day') => [p, 'a', t, kind, t === null ? null : prec, null, null];
  const L = (p, t, v, kind = 'onset', prec = 'day', unit = '%') => [p, 'l', t, kind, t === null ? null : prec, v, unit];
  const rows = [
    A('p01', '2018-06-01'), L('p01', '2018-05-30', 8.0), L('p01', '2018-06-05', 7.0),                                     // pair -1
    A('p02', '2018-06-01'), L('p02', '2018-05-30', 8.0),                                                                  // only pre
    A('p03', '2018-06-01'), L('p03', '2018-06-04', 6.0),                                                                  // only post
    L('p04', '2018-05-30', 8.0), L('p04', '2018-06-05', 7.0),                                                             // no anchor
    A('p05', '2018-06-01'), L('p05', '2018-04-01', 8.0), L('p05', '2018-09-01', 7.0),                                     // outside the window
    A('p06', '2018-06-01'), L('p06', '2018-05-30', 9), L('p06', '2018-05-30', 7), L('p06', '2018-06-03', 5), L('p06', '2018-06-03', 6), // tied days: 7 then 5, -2
    A('p07', '2018-06-01', 'onset'), L('p07', '2018-05-30', 8.0, 'effective'), L('p07', '2018-06-02', 6.5, 'effective'),   // cross kind: only when the run lists it
    A('p08', '2018-06-10'), A('p08', '2018-06-01'), A('p08', null), L('p08', '2018-05-31', 9.0), L('p08', '2018-06-02', 8.5), // first dated anchor is 06-01, -0.5
    A('p09', '2018-06-01'), L('p09', '2018-05-30', 8.0, 'onset', 'day', 'mmol/mol'), L('p09', '2018-05-31', null), L('p09', null, 7.0), L('p09', '2018-06-02', 7.5), // only post
    A('p10', '2018-06-01', 'onset', 'month'), L('p10', '2018-05-30', 8.0), L('p10', '2018-06-02', 7.0),                    // anchor too coarse
    A('p11', '2018-06-01'), L('p11', '2018-06-01', 8.0),                                                                   // on the anchor day only
    A('p12', '2018-06-01'), L('p12', '2018-05-30T08:00:00.000Z', 9, 'onset', 'instant'), L('p12', '2018-05-30T20:00:00.000Z', 7, 'onset', 'instant'), L('p12', '2018-06-02', 7.5), // later time wins: 7 to 7.5, +0.5
    A('p13', '2018-06-01'), L('p13', '2018-05-30', 7.0), L('p13', '2018-06-02', 7.0),                                      // unchanged
    A('p14', '2018-06-01'), L('p14', '2018-05-30', 7.0), L('p14', '2018-06-02', 7.2),                                      // +0.2: unchanged when tolerance is 0.2
    A('p15', null), L('p15', '2018-05-30', 7.0),                                                                           // anchor without a time
    A('unknown', '2018-06-01'), L('unknown', '2018-05-30', 8.0), L('unknown', '2018-06-02', 1.0), ['', 'l', '2018-05-30', 'onset', 'day', 8, '%'], [null, 'a', '2018-06-01', 'onset', 'day', null, null], // not patients
    ['p16', 'z', '2018-06-01', 'onset', 'day', null, null]                                                                 // a patient with neither element
  ];
  const real = (p) => p && p !== 'unknown';
  const patients = [...new Set(rows.map((r) => r[0]).filter(real))];
  const dated = (list) => list.filter((r) => r[2] !== null).sort((x, y) => { const a = x[2].slice(0, 10), b = y[2].slice(0, 10); return a < b ? -1 : a > b ? 1 : x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0; });
  const anchorOf = (p) => { const l = rows.filter((r) => r[0] === p && r[1] === 'a'); if (!l.length) return null; const r = dated(l)[0] || l[0]; return { t: r[2], kind: r[3], precision: r[4] }; };
  const valuesOf = (p) => rows.filter((r) => r[0] === p && r[1] === 'l').map((r) => ({ t: r[2], kind: r[3], precision: r[4], value: r[5], unit: r[6] }));
  try {
    await pool.query('DROP TABLE IF EXISTS cce_c7ctest');
    await pool.query('CREATE TABLE cce_c7ctest (patient text, system text, code text, t text, t_kind text, t_precision text, value_num numeric, unit text)');
    for (const [p, e, t, k, pr, v, u] of rows) await pool.query('INSERT INTO cce_c7ctest VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [p, e === 'a' ? 'S' : 'T', e, t, k, pr, v, u]);
    const runs = [['same kinds only', TP], ['onset to effective allowed', { ...TP, allow_kind_pairs: [['onset', 'effective']] }], ['tolerance 0.2', { ...TP, allow_kind_pairs: [['onset', 'effective']], tolerance: 0.2 }], ['narrow window', { ...TP, window_days: 2 }]];
    const seen = [];
    for (const [name, params] of runs) {
      const got = await temporal(pool, 'c7ctest', AN, LB, params);
      const want = changeSummary(patients.map((p) => patientWindows(anchorOf(p), valuesOf(p), params)), params);
      for (const k of Object.keys(want)) {
        if (typeof want[k] === 'number' && !Number.isInteger(want[k])) assert.ok(Math.abs(got[k] - want[k]) < 1e-9, `${name} ${k}: ${got[k]} vs ${want[k]}`);
        else assert.deepStrictEqual(got[k], want[k], `${name} ${k}`);
      }
      assert.strictEqual(got.n_patients, patients.length, name);
      seen.push([got.n_pairs, got.only_pre, got.only_post, got.up, got.down, got.unchanged]);
    }
    assert.deepStrictEqual(seen[0], [6, 1, 2, 2, 3, 1]);   // not a vacuous match, hand count of the first run: pairs p01 p06 p08 p12 p13 p14; only pre p02; only post p03 p09; up p12 p14; down p01 p06 p08; unchanged p13
  } finally { await pool.query('DROP TABLE IF EXISTS cce_c7ctest').catch(() => {}); await pool.end(); }
});

// ---- Row C7d: applyTemporalCellRule ----
const TR = { min_pairs: 20 };
const big = (o = {}) => { const r = { n_patients: 0, n_pairs: 40, only_pre: 10, only_post: 8, neither: 12, up: 25, down: 10, unchanged: 5, median_change: -0.5, q1: -1, q3: 0.5, ...o }; r.n_patients = r.n_pairs + r.only_pre + r.only_post + r.neither; return r; };
const mkSum = (o) => { const r = big(o); return { ...r, n_tested: r.up + r.down, ties_left_out: r.unchanged }; };

test('C7d: enough pairs and no count under 5: ready, everything shown, cells handed on', () => {
  const r = applyTemporalCellRule(mkSum(), TR);
  assert.deepStrictEqual([r.ok, r.status, r.reasons, r.min_pairs], [true, null, [], 20]);
  assert.deepStrictEqual(r.table, { n_pairs: 40, up: 25, down: 10, unchanged: 5, only_pre: 10, only_post: 8, neither: 12 });
  assert.deepStrictEqual([r.n_patients, r.n_tested, r.ties_left_out, r.median_change, r.q1, r.q3, r.direction], [70, 35, 5, -0.5, -1, 0.5, 'up']);
  assert.ok(r.p > 0 && r.p < 0.05);
  assert.deepStrictEqual(r.cells, { n_pairs: 40, up: 25, down: 10, unchanged: 5 });
});

test('C7d: pairs under the minimum give insufficient_data and no cells or statistics, with the small counts masked', () => {
  const r = applyTemporalCellRule(mkSum({ n_pairs: 3, up: 2, down: 1, unchanged: 0 }), TR);
  assert.deepStrictEqual([r.ok, r.status, r.reasons, r.cells], [false, 'insufficient_data', ['too_few_pairs'], null]);
  assert.deepStrictEqual([r.table.n_pairs, r.table.up, r.table.down, r.table.unchanged], ['<5', '<5', '<5', '<5']);
  assert.deepStrictEqual([r.n_patients, r.n_tested, r.median_change, r.q1, r.q3, r.p, r.direction], [null, null, null, null, null, null, null]);
  const own = applyTemporalCellRule(mkSum({ n_pairs: 3, up: 2, down: 1, unchanged: 0 }), TR, { mask: false });
  assert.deepStrictEqual([own.table.n_pairs, own.table.up, own.n_patients, own.status, own.median_change, own.p, own.cells], [3, 2, 33, 'insufficient_data', null, null, null]);   // owner sees counts, still no statistics
});

test('C7d: the minimum is never under 5, whatever the parameter says; exactly 5 pairs is not under it', () => {
  const five = { n_pairs: 5, up: 5, down: 0, unchanged: 0, only_pre: 6, only_post: 6, neither: 6 };
  assert.strictEqual(applyTemporalCellRule(mkSum({ ...five, n_pairs: 4, up: 4 }), { min_pairs: 1 }).ok, false);
  assert.strictEqual(applyTemporalCellRule(mkSum(five), { min_pairs: 1 }).ok, true);
  assert.strictEqual(applyTemporalCellRule(mkSum(five), { min_pairs: 6 }).ok, false);
  assert.strictEqual(applyTemporalCellRule(mkSum(five), { min_pairs: 5 }).min_pairs, 5);
});

test('C7d: a direction of 0 beside a large other one is not a small cell: statistics run, but a masked view hides them with the 0', () => {
  const s = mkSum({ n_pairs: 30, up: 30, down: 0, unchanged: 0 });
  const own = applyTemporalCellRule(s, TR, { mask: false });
  assert.deepStrictEqual([own.ok, own.direction, own.cells, own.median_change], [true, 'up', { n_pairs: 30, up: 30, down: 0, unchanged: 0 }, -0.5]);
  const m = applyTemporalCellRule(s, TR);
  assert.deepStrictEqual([m.ok, m.status, m.cells], [true, null, { n_pairs: 30, up: 30, down: 0, unchanged: 0 }]);   // the statistics may run on the cells
  assert.deepStrictEqual([m.table.up, m.table.down, m.table.unchanged], [30, '<5', '<5']);
  assert.deepStrictEqual([m.n_patients, m.n_tested, m.ties_left_out, m.median_change, m.q1, m.q3, m.p, m.direction], [null, null, null, null, null, null, null, null]);   // nothing that gives the 0 away
});

test('C7d: a small left-out count also hides the totals and statistics in a masked view (n_patients would give it away)', () => {
  const m = applyTemporalCellRule(mkSum({ neither: 2 }), TR);
  assert.deepStrictEqual([m.ok, m.table.neither, m.table.only_pre, m.n_patients, m.median_change, m.p], [true, '<5', 10, null, null, null]);
  const own = applyTemporalCellRule(mkSum({ neither: 2 }), TR, { mask: false });
  assert.deepStrictEqual([own.table.neither, own.n_patients, own.median_change, own.direction], [2, 60, -0.5, 'up']);
});

test('C7d: works on a changeSummary result, refuses bad parameters and bad summaries', () => {
  const pairs = Array.from({ length: 30 }, (_, i) => pr(8, i < 20 ? 7 : i < 27 ? 9 : 8)).concat(Array.from({ length: 6 }, () => pr(8, null)), Array.from({ length: 6 }, () => pr(null, 6)), Array.from({ length: 6 }, () => pr(null, null)));
  const sum = changeSummary(pairs, U);
  const own = applyTemporalCellRule(sum, TR, { mask: false });
  assert.deepStrictEqual([own.ok, own.cells, own.n_patients, own.direction, own.median_change], [true, { n_pairs: 30, up: 7, down: 20, unchanged: 3 }, 48, 'down', -1]);
  const r = applyTemporalCellRule(sum, TR);
  assert.deepStrictEqual([r.ok, r.table.unchanged, r.n_patients, r.direction, r.median_change], [true, '<5', null, null, null]);   // 3 unchanged are hidden, so is everything that rests on them
  for (const f of [() => applyTemporalCellRule(mkSum(), {}), () => applyTemporalCellRule(mkSum(), { min_pairs: 0 }), () => applyTemporalCellRule(mkSum(), { min_pairs: 2.5 }), () => applyTemporalCellRule(null, TR), () => applyTemporalCellRule(mkSum({ up: 1 }), TR), () => applyTemporalCellRule({ n_pairs: 1 }, TR)])
    assert.throws(f, { code: 'invalid' });
});

// ---- Row C8: eventWindows, eventRates, rateStatus ----
const evt = (t, kind = 'onset', precision = 'day') => ({ t, kind, precision });
const EP = { window_days: 30 }, RP = { window_days: 30, min_usable_time_share: 0.7 };
const ew = (a, e, p = EP) => eventWindows(a, e, p);
// n patients, each with the given pre and post event counts around 2018-06-01
const pt = (pre, post) => ew(evt('2018-06-01'), [...Array(pre).fill(evt('2018-05-20')), ...Array(post).fill(evt('2018-06-10'))]);

test('C8: events land before, on the day of, or after the anchor; the window is inclusive; nothing is dropped without a count', () => {
  const r = ew(evt('2018-06-01'), [evt('2018-05-02'), evt('2018-05-01'), evt('2018-06-01'), evt('2018-07-01'), evt('2018-07-02'), evt(null), evt('2018-06-03', 'effective'), evt('2018-06-03', 'onset', 'month')]);
  assert.deepStrictEqual(Object.values(r.counts), [1, 1, 1, 2, 1, 1, 1]);   // EVENT_CLASSES order: pre, at_anchor, post, outside, no_time, kind_mismatch, too_coarse
  assert.deepStrictEqual([r.anchor_status, r.unplaced], ['ok', 0]);
  assert.strictEqual(Object.values(r.counts).reduce((a, b) => a + b, 0), 8);
  assert.strictEqual(ew(evt('2018-06-01'), [evt('2018-06-03', 'effective')], { ...EP, allow_kind_pairs: [['onset', 'effective']] }).counts.post, 1);   // only when the run lists the pair
});

test('C8: an unusable anchor places nothing: every event is unplaced; bad input is refused', () => {
  assert.deepStrictEqual([ew(null, [evt('2018-06-03')]).anchor_status, ew(null, [evt('2018-06-03')]).unplaced], ['no_anchor', 1]);
  assert.strictEqual(ew(evt(null), [evt('2018-06-03')]).anchor_status, 'anchor_no_time');
  assert.strictEqual(ew(evt('2018-06-01', 'onset', 'year'), [evt('2018-06-03')]).anchor_status, 'anchor_too_coarse');
  for (const f of [() => ew(evt('2018-06-01'), 'x'), () => ew(evt('2018-06-01'), [null]), () => ew(evt('2018-06-01'), [evt('2018-02-31')]), () => ew(evt('2018-06-01'), [], {}), () => ew('x', [])])
    assert.throws(f, { code: 'invalid' });
});

test('C8: rates over usable patients, hand-checked: 4 patients, 8 events before, 20 after, 30-day windows', () => {
  const r = eventRates([pt(2, 5), pt(3, 6), pt(2, 4), pt(1, 5)], RP);
  assert.deepStrictEqual([r.usable, r.events_pre, r.events_post, r.up, r.down, r.tied], [4, 8, 20, 4, 0, 0]);
  assert.ok(Math.abs(r.rate_pre - 8 / 120 * 365) < 1e-9 && Math.abs(r.rate_post - 20 / 120 * 365) < 1e-9);
  assert.ok(Math.abs(r.ratio - 2.5) < 1e-12);
  assert.deepStrictEqual([r.n_tested, r.p, r.direction, r.time_ok, r.status], [4, 0.125, 'up', true, null]);   // exact sign test, 4 against 0: 2 * 1/16
});

test('C8: the patient is the unit: many events in one patient count once; ties are left out of the test', () => {
  const r = eventRates([pt(0, 50), pt(3, 1), pt(2, 2), pt(1, 1), pt(1, 2)], RP);
  assert.deepStrictEqual([r.up, r.down, r.tied, r.n_tested, r.events_post], [2, 1, 2, 3, 56]);
  assert.strictEqual(r.p, 1);   // 2 against 1
});

test('C8: the 70% rule: under the share of usable patients the dates are unusable; patients with no anchor are not exposed', () => {
  const bad = ew(evt('2018-06-01'), [evt(null), evt('2018-06-10')]), coarse = ew(evt('2018-06-01'), [evt('2018-06-10', 'onset', 'month')]), none = ew(null, [evt('2018-06-10')]), noAnc = ew(evt(null), []);
  const ok7 = eventRates([...Array(7).fill(0).map(() => pt(1, 2)), bad, coarse, none], RP);   // 7 usable of 9 exposed (one has no anchor at all)
  assert.deepStrictEqual([ok7.n_patients, ok7.no_anchor, ok7.exposed, ok7.usable], [10, 1, 9, 7]);
  assert.ok(Math.abs(ok7.usable_share - 7 / 9) < 1e-12); assert.deepStrictEqual([ok7.time_ok, ok7.status], [true, null]);
  const low = eventRates([...Array(6).fill(0).map(() => pt(1, 2)), bad, coarse, noAnc, none], RP);   // 6 of 9: 0.667
  assert.deepStrictEqual([low.exposed, low.usable, low.time_ok, low.status], [9, 6, false, 'unusable_dates']);
  assert.strictEqual(eventRates([pt(1, 2), bad], { ...RP, min_usable_time_share: 0.5 }).time_ok, true);   // exactly 0.5 is enough
  const empty = eventRates([none], RP);
  assert.deepStrictEqual([empty.exposed, empty.usable_share, empty.time_ok, empty.rate_pre, empty.ratio, empty.p], [0, null, false, null, null, null]);
});

test('C8: no event before gives no ratio; events on the anchor day are in neither rate', () => {
  const r = eventRates([ew(evt('2018-06-01'), [evt('2018-06-01'), evt('2018-06-05')]), pt(0, 3)], RP);
  assert.deepStrictEqual([r.ratio, r.rate_pre, r.events_post, r.at_anchor_events], [null, 0, 4, 1]);
});

test('C8: rateStatus: supported, weak, unsupported, insufficient_data; the thresholds are passed in', () => {
  const SP = { q_max: 0.05, lift_min: 1.5, lift_max: 0.67 };
  const base = { time_ok: true, p: 0.01, ratio: 2.5, q: 0.02 };
  assert.deepStrictEqual(rateStatus(base, SP), { status: 'supported', q_ok: true, effect_ok: true, reasons: [] });
  assert.strictEqual(rateStatus({ ...base, ratio: 0.5 }, SP).status, 'supported');   // a fall at or under lift_max
  assert.deepStrictEqual([rateStatus({ ...base, ratio: 1.2 }, SP).status, rateStatus({ ...base, ratio: 1.2 }, SP).reasons], ['weak', ['ratio_within_limits']]);
  assert.strictEqual(rateStatus({ ...base, q: 0.2 }, SP).status, 'weak');
  assert.strictEqual(rateStatus({ ...base, q: 0.05 }, SP).q_ok, false);   // q must be below q_max
  assert.deepStrictEqual([rateStatus({ ...base, q: 0.2, ratio: 1 }, SP).status, rateStatus({ ...base, ratio: null }, SP).reasons, rateStatus({ ...base, ratio: null }, SP).status], ['unsupported', ['ratio_undefined'], 'weak']);
  assert.deepStrictEqual(rateStatus({ ...base, time_ok: false }, SP), { status: 'insufficient_data', q_ok: null, effect_ok: null, reasons: ['unusable_dates'] });
  assert.deepStrictEqual(rateStatus({ ...base, p: null }, SP).reasons, ['nothing_to_test']);
  for (const f of [() => rateStatus(base, {}), () => rateStatus(base, { ...SP, lift_min: 1 }), () => rateStatus(base, { ...SP, lift_max: 1 }), () => rateStatus({ ...base, q: undefined }, SP), () => rateStatus(null, SP)]) assert.throws(f, { code: 'invalid' });
});

test('C8: eventRates refuses bad parameters and things that are not eventWindows results', () => {
  for (const f of [() => eventRates([], {}), () => eventRates([], { window_days: 30 }), () => eventRates([], { window_days: 30, min_usable_time_share: 0 }), () => eventRates([], { window_days: 30, min_usable_time_share: 1.1 }),
    () => eventRates('x', RP), () => eventRates([{}], RP), () => eventRates([{ anchor_status: 'ok', counts: { pre: 1 }, unplaced: 0 }], RP)]) assert.throws(f, { code: 'invalid' });
});

// ---- Row C8b: rateQuery ----
const EV = { system: 'T', code: 'e' };
const rrow = (o = {}) => ({ n_patients: 20, no_anchor: 4, exposed: 16, usable: 14, events_pre: 10, events_post: 30, at_anchor_events: 2, up: 11, down: 2, tied: 1, ...o });

test('C8b: one parameterised SELECT on the batch table; codes, window and kinds are values, never text in the SQL', () => {
  const q = rateQuery('demo_1', { system: 'http://x.org/s', code: "a'; DROP TABLE y;--" }, EV, { ...EP, allow_kind_pairs: [['onset', 'effective']] });
  assert.deepStrictEqual(q.values, ['http://x.org/s', "a'; DROP TABLE y;--", 'T', 'e', 30, ['onset'], ['effective']]);
  assert.ok(q.text.includes('FROM cce_demo_1') && /\$1/.test(q.text) && /\$5::int/.test(q.text));
  assert.ok(!/INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE/i.test(q.text) && !q.text.includes('http://x.org'));
  assert.ok(q.text.trimStart().startsWith('WITH') && !q.text.includes(';'));
  assert.deepStrictEqual(rateQuery('demo', AN, EV, EP).values.slice(5), [[], []]);
});

test('C8b: only aggregates leave the database: the answer columns are the ten counts, nothing about a patient', () => {
  const t = rateQuery('demo', AN, EV, EP).text;
  const last = t.slice(t.lastIndexOf('SELECT (SELECT count(*) FROM pt)'));
  assert.deepStrictEqual([...last.matchAll(/ AS (\w+)/g)].map((m) => m[1]), ['n_patients', 'no_anchor', 'exposed', 'usable', 'events_pre', 'events_post', 'at_anchor_events', 'up', 'down', 'tied']);
});

test('C8b: bad batch, elements or parameters are refused before any SQL', () => {
  const bads = [() => rateQuery('x; DROP TABLE y', AN, EV, EP), () => rateQuery('', AN, EV, EP), () => rateQuery('demo', null, EV, EP), () => rateQuery('demo', AN, { system: 'T' }, EP),
    () => rateQuery('demo', { ...AN, value_rule: { op: '>=', value: 1 } }, EV, EP), () => rateQuery('demo', AN, { ...EV, window: { days: 3 } }, EP), () => rateQuery('demo', AN, EV),
    () => rateQuery('demo', AN, EV, {}), () => rateQuery('demo', AN, EV, { window_days: 0 }), () => rateQuery('demo', AN, EV, { ...EP, allow_kind_pairs: [['onset', 'nope']] })];
  bads.forEach((f, i) => assert.throws(f, { code: 'invalid' }, `bad case ${i}`));
});

test('C8b: rateSummaryOf gives the eventRates shape (shared numbers), text counts from pg are read, bad rows are refused', () => {
  const r = rateSummaryOf(rrow({ usable: '14' }), RP);
  assert.deepStrictEqual([r.n_patients, r.no_anchor, r.exposed, r.usable, r.up, r.down, r.tied, r.events_pre, r.events_post, r.at_anchor_events], [20, 4, 16, 14, 11, 2, 1, 10, 30, 2]);
  assert.ok(Math.abs(r.usable_share - 14 / 16) < 1e-12 && r.time_ok && r.status === null);
  assert.ok(Math.abs(r.rate_pre - 10 / (14 * 30) * 365) < 1e-9 && Math.abs(r.ratio - 3) < 1e-12);
  assert.deepStrictEqual([r.n_tested, r.direction, r.p_method], [13, 'up', 'sign_test_exact']);
  assert.strictEqual(rateSummaryOf(rrow({ usable: 8, up: 5, down: 2, tied: 1 }), RP).status, 'unusable_dates');   // 8 of 16 is under 0.7
  for (const o of [{ up: 12 }, { no_anchor: 5 }, { usable: 17, up: 14 }, { events_pre: -1 }, { tied: '1.5' }]) assert.throws(() => rateSummaryOf(rrow(o), RP), { code: 'invalid' });
  assert.throws(() => rateSummaryOf(undefined, RP), { code: 'invalid' });
  assert.throws(() => rateSummaryOf(rrow(), {}), { code: 'invalid' });
});

test('C8b: rates() sends the query with its values to the pool and checks the one row', async () => {
  let seen = null;
  const db = { query: async (text, values) => { seen = { text, values }; return { rows: [rrow()] }; } };
  const r = await rates(db, 'demo', AN, EV, { ...RP });
  assert.strictEqual(r.usable, 14); assert.strictEqual(seen.values[0], 'S'); assert.strictEqual(seen.values[4], 30);
});

test('C8b on PostgreSQL: the aggregates equal eventWindows plus eventRates over every patient', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  // [patient, element, t, kind, precision]
  const A = (p, t, kind = 'onset', prec = 'day') => [p, 'a', t, kind, t === null ? null : prec];
  const E = (p, t, kind = 'onset', prec = 'day') => [p, 'e', t, kind, t === null ? null : prec];
  const rows = [
    A('p01', '2018-06-01'), E('p01', '2018-05-20'), E('p01', '2018-05-25'), E('p01', '2018-06-10'), E('p01', '2018-06-12'), E('p01', '2018-06-20'),   // 2 before, 3 after: up
    A('p02', '2018-06-01'), E('p02', '2018-05-20'), E('p02', '2018-05-21'), E('p02', '2018-06-10'),                                                  // 2 before, 1 after: down
    A('p03', '2018-06-01'), E('p03', '2018-05-20'), E('p03', '2018-06-10'),                                                                          // tied
    A('p04', '2018-06-01'),                                                                                                                          // no events: usable, tied
    E('p05', '2018-05-20'), E('p05', '2018-06-10'),                                                                                                  // no anchor: not exposed
    A('p06', '2018-06-01'), E('p06', '2018-06-01'), E('p06', '2018-06-01T23:00:00.000Z', 'onset', 'instant'), E('p06', '2018-06-09'),               // anchor-day events out of both rates
    A('p07', '2018-06-01'), E('p07', '2018-06-10'), E('p07', null),                                                                                  // an undated event: patient unusable
    A('p08', '2018-06-01'), E('p08', '2018-06-10', 'effective'),                                                                                     // kind mismatch unless the run lists the pair
    A('p09', '2018-06-01'), E('p09', '2018-06-10', 'onset', 'month'),                                                                                // too coarse: unusable
    A('p10', '2018-06-01', 'onset', 'year'), E('p10', '2018-06-10'),                                                                                 // anchor too coarse
    A('p11', null), E('p11', '2018-06-10'),                                                                                                          // anchor with no time: exposed, unusable
    A('p12', '2018-06-10'), A('p12', '2018-06-01'), A('p12', null), E('p12', '2018-06-09'), E('p12', '2018-06-02'), E('p12', '2018-04-01'), E('p12', '2018-08-01'), // first dated anchor 06-01; 2 after, 0 before
    A('p13', '2018-06-01'), E('p13', '2018-05-02'), E('p13', '2018-05-01'), E('p13', '2018-07-01'), E('p13', '2018-07-02'),                          // window edges: 05-02 and 07-01 in, 05-01 and 07-02 out: tied
    A('unknown', '2018-06-01'), E('unknown', '2018-06-10'), ['', 'e', '2018-06-10', 'onset', 'day'], [null, 'a', '2018-06-01', 'onset', 'day'],     // not patients
    ['p14', 'z', '2018-06-01', 'onset', 'day']                                                                                                       // a patient with neither element
  ];
  const real = (p) => p && p !== 'unknown';
  const patients = [...new Set(rows.map((r) => r[0]).filter(real))];
  const dated = (list) => list.filter((r) => r[2] !== null).sort((x, y) => { const a = x[2].slice(0, 10), b = y[2].slice(0, 10); return a < b ? -1 : a > b ? 1 : x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0; });
  const anchorOf = (p) => { const l = rows.filter((r) => r[0] === p && r[1] === 'a'); if (!l.length) return null; const r = dated(l)[0] || l[0]; return { t: r[2], kind: r[3], precision: r[4] }; };
  const eventsOf = (p) => rows.filter((r) => r[0] === p && r[1] === 'e').map((r) => ({ t: r[2], kind: r[3], precision: r[4] }));
  try {
    await pool.query('DROP TABLE IF EXISTS cce_c8btest');
    await pool.query('CREATE TABLE cce_c8btest (patient text, system text, code text, t text, t_kind text, t_precision text)');
    for (const [p, e, t, k, pr] of rows) await pool.query('INSERT INTO cce_c8btest VALUES ($1, $2, $3, $4, $5, $6)', [p, e === 'e' ? 'T' : 'S', e, t, k, pr]);
    const runs = [['same kinds only', EP], ['onset to effective allowed', { ...EP, allow_kind_pairs: [['onset', 'effective']] }], ['narrow window', { window_days: 5 }]];
    const seen = [];
    for (const [name, params] of runs) {
      const rp = { ...params, min_usable_time_share: 0.7 };
      const got = await rates(pool, 'c8btest', AN, EV, rp);
      const want = eventRates(patients.map((p) => eventWindows(anchorOf(p), eventsOf(p), params)), rp);
      for (const k of Object.keys(want)) {
        if (typeof want[k] === 'number' && !Number.isInteger(want[k])) assert.ok(Math.abs(got[k] - want[k]) < 1e-9, `${name} ${k}: ${got[k]} vs ${want[k]}`);
        else assert.deepStrictEqual(got[k], want[k], `${name} ${k}`);
      }
      seen.push([got.n_patients, got.no_anchor, got.exposed, got.usable, got.events_pre, got.events_post, got.at_anchor_events, got.up, got.down, got.tied]);
    }
    // not a vacuous match, hand count of the first run: 14 patients, p05 and p14 without an anchor, 12 exposed; unusable p07 p08 p09 p10 p11 leaves 7 usable (p01 p02 p03 p04 p06 p12 p13)
    assert.deepStrictEqual(seen[0], [14, 2, 12, 7, 6, 9, 2, 3, 1, 3]);   // events before 6 (p01 2, p02 2, p03 1, p13 1), after 9, on the anchor day 2 (p06); up p01 p06 p12; down p02; tied p03 p04 p13
  } finally { await pool.query('DROP TABLE IF EXISTS cce_c8btest').catch(() => {}); await pool.end(); }
});

// ---- Row C8c: applyRateCellRule ----
const RR = { min_usable: 20 };
const rr = (o = {}) => rateSummaryOf({ n_patients: 70, no_anchor: 10, exposed: 60, usable: 50, events_pre: 40, events_post: 120, at_anchor_events: 9, up: 30, down: 8, tied: 12, ...o }, RP);

test('C8c: enough usable patients, usable dates, no count under 5: ready, everything shown, cells handed on', () => {
  const r = applyRateCellRule(rr(), RR);
  assert.deepStrictEqual([r.ok, r.status, r.reasons, r.min_usable, r.time_ok], [true, null, [], 20, true]);
  assert.deepStrictEqual(r.table, { no_anchor: 10, exposed: 60, usable: 50, up: 30, down: 8, tied: 12, events_pre: 40, events_post: 120, at_anchor_events: 9 });
  assert.deepStrictEqual([r.n_patients, r.n_tested, r.direction], [70, 38, 'up']); assert.ok(Math.abs(r.ratio - 3) < 1e-12);
  assert.ok(r.p > 0 && r.p < 0.01 && Math.abs(r.usable_share - 50 / 60) < 1e-12 && r.rate_pre > 0 && r.rate_post > r.rate_pre);
  assert.deepStrictEqual(r.cells, { usable: 50, up: 30, down: 8, tied: 12, events_pre: 40, events_post: 120 });
});

test('C8c: usable patients under the minimum give insufficient_data and no cells or statistics; small counts are masked', () => {
  const r = applyRateCellRule(rr({ n_patients: 20, no_anchor: 8, exposed: 12, usable: 11, up: 3, down: 2, tied: 6, events_pre: 4, events_post: 6, at_anchor_events: 0 }), RR);
  assert.deepStrictEqual([r.ok, r.status, r.reasons, r.cells], [false, 'insufficient_data', ['too_few_usable'], null]);
  assert.deepStrictEqual([r.table.usable, r.table.up, r.table.down, r.table.events_pre, r.table.at_anchor_events], [11, '<5', '<5', '<5', '<5']);
  assert.deepStrictEqual([r.n_patients, r.usable_share, r.n_tested, r.rate_pre, r.rate_post, r.ratio, r.p, r.direction], [null, null, null, null, null, null, null, null]);
  const own = applyRateCellRule(rr({ n_patients: 20, no_anchor: 8, exposed: 12, usable: 11, up: 3, down: 2, tied: 6, events_pre: 4, events_post: 6, at_anchor_events: 0 }), RR, { mask: false });
  assert.deepStrictEqual([own.table.up, own.n_patients, own.n_tested, own.status, own.ratio, own.p, own.cells], [3, 20, 5, 'insufficient_data', null, null, null]);   // owner sees counts, still no statistics
});

test('C8c: unusable dates (the 70% rule) are a reason of their own, beside or instead of too few patients', () => {
  const low = rr({ exposed: 60, usable: 30, up: 20, down: 5, tied: 5 });   // 0.5 of exposed
  const r = applyRateCellRule(low, RR);
  assert.deepStrictEqual([r.ok, r.status, r.reasons, r.time_ok, r.cells, r.ratio], [false, 'insufficient_data', ['unusable_dates'], false, null, null]);
  assert.deepStrictEqual(applyRateCellRule(rr({ exposed: 60, usable: 6, up: 4, down: 1, tied: 1, events_pre: 6, events_post: 9 }), RR, { mask: false }).reasons, ['unusable_dates', 'too_few_usable']);
});

test('C8c: the minimum is never under 5, whatever the parameter says; exactly 5 usable patients is not under it', () => {
  const five = { n_patients: 30, no_anchor: 20, exposed: 10, usable: 8, up: 5, down: 0, tied: 3, events_pre: 5, events_post: 9, at_anchor_events: 5 };
  assert.strictEqual(applyRateCellRule(rr({ ...five, usable: 4, up: 4, down: 0, tied: 0 }), { min_usable: 1 }).ok, false);
  assert.strictEqual(applyRateCellRule(rr({ ...five, exposed: 5, usable: 5, no_anchor: 25, up: 5, tied: 0 }), { min_usable: 1 }).ok, true);
  assert.strictEqual(applyRateCellRule(rr(five), { min_usable: 9 }).ok, false);
  assert.strictEqual(applyRateCellRule(rr(five), { min_usable: 5 }).min_usable, 5);
});

test('C8c: a direction of 0 beside a large other one is not a small cell: statistics run, a masked view hides them with the 0', () => {
  const s = rr({ up: 38, down: 0, tied: 12 });
  const m = applyRateCellRule(s, RR);
  assert.deepStrictEqual([m.ok, m.table.down, m.table.up], [true, '<5', 38]);
  assert.deepStrictEqual(m.cells, { usable: 50, up: 38, down: 0, tied: 12, events_pre: 40, events_post: 120 });   // the statistics may run on the cells
  assert.deepStrictEqual([m.n_patients, m.usable_share, m.n_tested, m.rate_pre, m.rate_post, m.ratio, m.p, m.direction], [null, null, null, null, null, null, null, null]);
  const own = applyRateCellRule(s, RR, { mask: false });
  assert.deepStrictEqual([own.table.down, own.n_patients, own.direction], [0, 70, 'up']); assert.ok(Math.abs(own.ratio - 3) < 1e-12);
});

test('C8c: a small event count or left-out patient count also hides the totals and statistics in a masked view', () => {
  const m = applyRateCellRule(rr({ no_anchor: 2, n_patients: 62 }), RR);
  assert.deepStrictEqual([m.ok, m.table.no_anchor, m.n_patients, m.ratio, m.p], [true, '<5', null, null, null]);
  const e = applyRateCellRule(rr({ at_anchor_events: 3 }), RR);
  assert.deepStrictEqual([e.table.at_anchor_events, e.n_patients, e.direction], ['<5', null, null]);
});

test('C8c: works on an eventRates result, refuses bad parameters and bad results', () => {
  const res = eventRates([...Array(25).fill(0).map(() => pt(2, 5)), ...Array(5).fill(0).map(() => pt(1, 1))], RP);
  const r = applyRateCellRule(res, RR, { mask: false });
  assert.deepStrictEqual([r.ok, r.cells.usable, r.cells.up, r.cells.tied, r.direction], [true, 30, 25, 5, 'up']);
  assert.deepStrictEqual([applyRateCellRule(res, RR).direction, applyRateCellRule(res, RR).table.down], [null, '<5']);   // down is 0: hidden, and so is what rests on it
  const base = rr();
  for (const f of [() => applyRateCellRule(base, {}), () => applyRateCellRule(base, { min_usable: 0 }), () => applyRateCellRule(null, RR), () => applyRateCellRule({ ...base, up: 31 }, RR),
    () => applyRateCellRule({ ...base, time_ok: 'yes' }, RR), () => applyRateCellRule({ ...base, ratio: 'x' }, RR), () => applyRateCellRule({ n_pairs: 3 }, RR)]) assert.throws(f, { code: 'invalid' });
});
