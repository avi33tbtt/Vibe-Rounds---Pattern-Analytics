// Row C5a tests: the order classifier and the tally (pure), plus the planted fixture's obesity then HTN order. Run: node --test test/miner-seq.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { classifyOrder, tallyOrder, dayNumber, CLASSES } = require('../miner-seq');

const at = (t, kind = 'onset', precision = 'day') => ({ t, kind, precision });
const inst = (t, kind = 'onset') => at(t, kind, 'instant');
const W = { window_days: 30 };
const cls = (a, b, p = W) => classifyOrder(a, b, p);

test('A then B, B then A, and neither, by whole days', () => {
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-02')), 'a_then_b');
  assert.strictEqual(cls(at('2018-01-02'), at('2018-01-01')), 'b_then_a');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-06-01')), 'neither');
  assert.strictEqual(cls(at('2018-06-01'), at('2018-01-01')), 'neither');
});

test('the window is inclusive: exactly window_days apart counts, one more day does not, in both directions', () => {
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-31')), 'a_then_b');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-02-01')), 'neither');
  assert.strictEqual(cls(at('2018-01-31'), at('2018-01-01')), 'b_then_a');
  assert.strictEqual(cls(at('2018-02-01'), at('2018-01-01')), 'neither');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-02'), { window_days: 1 }), 'a_then_b');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-03'), { window_days: 1 }), 'neither');
});

test('same calendar day is same_day, never before or after (PD-12), even for instants hours apart', () => {
  assert.strictEqual(cls(at('2018-03-05'), at('2018-03-05')), 'same_day');
  assert.strictEqual(cls(inst('2018-03-05T00:00:00.000Z'), inst('2018-03-05T23:59:59.000Z')), 'same_day');
  assert.strictEqual(cls(inst('2018-03-05T23:59:59.000Z'), inst('2018-03-06T00:00:01.000Z')), 'a_then_b');   // a second apart, two dates
  assert.strictEqual(cls(at('2018-03-05'), inst('2018-03-05T10:00:00.000Z')), 'same_day');                   // day and instant mix
});

test('a missing element or a missing time is no_time, whichever side', () => {
  for (const [a, b] of [[null, at('2018-01-01')], [at('2018-01-01'), null], [null, null], [{ t: null, kind: 'onset', precision: null }, at('2018-01-01')], [at('2018-01-01'), { t: null }], [undefined, undefined]])
    assert.strictEqual(cls(a, b), 'no_time');
});

test('different time kinds are never compared (kind_mismatch), even when the dates would give an order', () => {
  assert.strictEqual(cls(at('2018-01-01', 'onset'), at('2018-01-02', 'effective')), 'kind_mismatch');
  assert.strictEqual(cls(at('2018-01-01', 'recorded'), at('2018-01-01', 'effective')), 'kind_mismatch');
  assert.strictEqual(cls(at('2018-01-01', 'effective'), at('2018-01-02', 'effective')), 'a_then_b');
});

test('year or month precision is too_coarse on either side, and the check order is no_time, kind, coarse', () => {
  assert.strictEqual(cls(at('2018-01-01', 'onset', 'month'), at('2018-01-20')), 'too_coarse');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-01', 'onset', 'year')), 'too_coarse');
  assert.strictEqual(cls(at('2018-01-01', 'onset', 'year'), at('2018-01-01', 'effective')), 'kind_mismatch');
  assert.strictEqual(cls(null, at('2018-01-01', 'onset', 'year')), 'no_time');
});

test('calendar edges: leap day, year end, and an instant counts by its UTC date', () => {
  assert.strictEqual(cls(at('2016-02-28'), at('2016-03-01'), { window_days: 2 }), 'a_then_b');   // 2 days across a leap day
  assert.strictEqual(cls(at('2017-02-28'), at('2017-03-01'), { window_days: 1 }), 'a_then_b');   // 1 day, no leap day
  assert.strictEqual(cls(at('2017-12-31'), at('2018-01-01'), { window_days: 1 }), 'a_then_b');
  assert.strictEqual(dayNumber('1970-01-02', 'x') - dayNumber('1970-01-01', 'x'), 1);
  assert.strictEqual(cls(inst('2018-01-01T23:30:00.000Z'), inst('2018-01-02T00:30:00.000Z')), 'a_then_b');
});

test('a bad window, kind, precision or date is refused, not guessed', () => {
  for (const p of [{}, { window_days: 0 }, { window_days: -3 }, { window_days: 1.5 }, { window_days: '30' }, null])
    assert.throws(() => cls(at('2018-01-01'), at('2018-01-02'), p), (e) => e.code === 'invalid');
  assert.throws(() => classifyOrder(at('2018-01-01'), at('2018-01-02')), (e) => e.code === 'invalid');   // no params at all
  for (const a of [{ t: '2018-01-01', kind: 'made-up', precision: 'day' }, { t: '2018-01-01', kind: 'onset', precision: 'hour' }, at('2018-02-30'), at('last week'), at('2018-13-01'), 'x', [1]])
    assert.throws(() => cls(a, at('2018-01-02')), (e) => e.code === 'invalid');
});

test('classifyOrder does not change its input and is the same each time', () => {
  const a = at('2018-01-01'), b = at('2018-01-09'), copy = JSON.stringify([a, b]);
  assert.strictEqual(cls(a, b), cls(a, b));
  assert.strictEqual(JSON.stringify([a, b]), copy);
});

test('tallyOrder counts every class, n and usable; unknown classes are refused', () => {
  assert.deepStrictEqual(tallyOrder([]), { ...Object.fromEntries(CLASSES.map((c) => [c, 0])), n: 0, usable: 0 });
  const t = tallyOrder(['a_then_b', 'a_then_b', 'b_then_a', 'same_day', 'neither', 'no_time', 'kind_mismatch', 'too_coarse', 'too_coarse']);
  assert.deepStrictEqual([t.a_then_b, t.b_then_a, t.same_day, t.neither, t.no_time, t.kind_mismatch, t.too_coarse, t.n, t.usable], [2, 1, 1, 1, 1, 1, 2, 9, 5]);
  for (const x of [['a_then_b', 'sideways'], 'a_then_b', null]) assert.throws(() => tallyOrder(x), (e) => e.code === 'invalid');
});

test('planted fixture: obesity then HTN within 10 years is A then B in all 12 patients that have both dated; the undated HTN is no_time', () => {
  const dir = path.join(__dirname, 'fixtures', 'planted');
  const X = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8')).entry.map((e) => e.resource).filter((r) => r.resourceType === 'Condition');
  const first = (code) => {
    const m = new Map();
    for (const r of res.filter((x) => x.code.coding[0].code === code)) {
      const p = r.subject.reference.replace('Patient/', ''), t = r.onsetDateTime || null;
      m.set(p, t === null ? { t: null, kind: 'onset', precision: null } : { t, kind: 'onset', precision: t.length === 10 ? 'day' : t.length === 7 ? 'month' : t.length === 4 ? 'year' : 'instant' });
    }
    return m;
  };
  const ob = first(X.codes.obesity.code), ht = first(X.codes.htn.code);
  const out = [...ob.keys()].filter((p) => ht.has(p)).map((p) => classifyOrder(ob.get(p), ht.get(p), { window_days: 3650 }));
  const t = tallyOrder(out);
  assert.strictEqual(t.a_then_b, X.order_obesity_before_htn.obesity_first);
  assert.strictEqual(t.b_then_a, X.order_obesity_before_htn.htn_first);
  assert.strictEqual(t.same_day, X.order_obesity_before_htn.same_time);
  assert.strictEqual(classifyOrder(ob.get('pp38') || null, ht.get(X.missing_date.patient), { window_days: 3650 }), 'no_time');
});
