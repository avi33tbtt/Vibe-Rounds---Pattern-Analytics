// Row C7a tests: patientWindows, the windows around an anchor event for one patient's lab series (pure). Run: node --test test/miner-temporal.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { patientWindows, CLASSES } = require('../miner-temporal');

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
