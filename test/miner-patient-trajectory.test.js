// Row Q3b tests: trajectoryDifference, one patient's course of a lab against the reference patients' (change from the first reading, median and MAD). In memory only.
// Run: node --test test/miner-patient-trajectory.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../miner-patient');

const U = 'mg/dL';
const rd = (t, value, unit = U) => ({ t, value, unit });
// first reading on 2020-01-01, second 90 days later on 2020-03-31 (2020 is a leap year): change = second - first
const pat = (id, first, second, day2 = '2020-03-31') => ({ id, readings: [rd('2020-01-01', first), rd(day2, second)] });
const REF = [pat('r1', 10, 11), pat('r2', 10, 12), pat('r3', 10, 13), pat('r4', 10, 11), pat('r5', 10, 12), pat('r6', 10, 14)];   // changes 1, 2, 3, 1, 2, 4: median 2, MAD 1
const PR = { unit: U, offsets: [90], tolerance_days: 5, z_min: 3.5, min_points: 5 };

test('by hand: reference changes 1,2,3,1,2,4 have median 2 and MAD 1; a target change of +12 has robust z 10 / 1.4826 and is flagged', () => {
  const r = P.trajectoryDifference(pat('t', 10, 22), REF, PR);
  const o = r.offsets[0];
  assert.deepStrictEqual([o.status, o.target_change, o.median, o.mad, o.reference_n, o.direction], ['ok', 12, 2, 1, 6, 'high']);
  assert.ok(Math.abs(o.z - 10 / 1.4826) < 1e-9, String(o.z));
  assert.deepStrictEqual([r.flagged, r.compared, r.largest.offset, r.scope, r.population_finding, r.result, r.kind], [true, 1, 90, 'patient', false, 'needs_investigation', 'trajectory_difference']);
  assert.ok(!('p' in o) && !('q' in o));
});

test('a target inside the reference spread is not flagged; a fall is "low"', () => {
  assert.strictEqual(P.trajectoryDifference(pat('t', 10, 12), REF, PR).flagged, false);
  const low = P.trajectoryDifference(pat('t', 10, -5), REF, PR);
  assert.deepStrictEqual([low.offsets[0].direction, low.flagged], ['low', true]);
});

test('the reading nearest the offset within the tolerance is used; outside it the target has no reading; the first reading is never the answer', () => {
  assert.strictEqual(P.trajectoryDifference(pat('t', 10, 22, '2020-04-04'), REF, PR).offsets[0].target_change, 12);   // 94 days: within 5
  assert.strictEqual(P.trajectoryDifference(pat('t', 10, 22, '2020-04-20'), REF, PR).offsets[0].status, 'target_no_reading');   // 110 days
  const r = P.trajectoryDifference({ id: 't', readings: [rd('2020-01-01', 10)] }, REF, { ...PR, offsets: [1], tolerance_days: 5 });
  assert.strictEqual(r.offsets[0].status, 'target_no_reading');
  const two = P.trajectoryDifference(pat('t', 10, 22), REF, { ...PR, offsets: [30, 90] });
  assert.deepStrictEqual(two.offsets.map((o) => o.status), ['target_no_reading', 'ok']);
});

test('too few reference patients with a reading, or no spread, gives no comparison; the minimum is never under 5', () => {
  const few = P.trajectoryDifference(pat('t', 10, 22), REF.slice(0, 4), { ...PR, min_points: 1 });
  assert.deepStrictEqual([few.offsets[0].status, few.offsets[0].reference_n, few.min_points, few.compared, few.flagged, few.largest], ['insufficient_reference', 4, 5, 0, false, null]);
  const same = ['a', 'b', 'c', 'd', 'e'].map((id) => pat(id, 10, 12));
  assert.strictEqual(P.trajectoryDifference(pat('t', 10, 99), same, PR).offsets[0].status, 'no_spread');
  const sparse = [...REF.slice(0, 4), pat('x', 10, 11, '2020-07-01'), pat('y', 10, 11, '2020-07-01')];   // x and y have no reading near day 90
  assert.strictEqual(P.trajectoryDifference(pat('t', 10, 22), sparse, PR).offsets[0].reference_n, 4);
});

test('units are never converted: other-unit readings are ignored for target and reference', () => {
  const t = { id: 't', readings: [rd('2020-01-01', 10), rd('2020-03-31', 500, 'mmol/L'), rd('2020-03-31', 22)] };
  assert.strictEqual(P.trajectoryDifference(t, REF, PR).offsets[0].target_change, 12);
  const refmix = [...REF, { id: 'm', readings: [rd('2020-01-01', 10, 'mmol/L'), rd('2020-03-31', 99, 'mmol/L')] }];
  assert.strictEqual(P.trajectoryDifference(pat('t', 10, 22), refmix, PR).offsets[0].reference_n, 6);
});

test('bad input is refused; the input is not changed', () => {
  const before = JSON.stringify(REF);
  P.trajectoryDifference(pat('t', 10, 22), REF, PR); assert.strictEqual(JSON.stringify(REF), before);
  const t = pat('t', 10, 22), bad = (params, re) => assert.throws(() => P.trajectoryDifference(t, REF, params), re);
  bad({ ...PR, offsets: [] }, /offsets/); bad({ ...PR, offsets: [0] }, /offsets/); bad({ ...PR, tolerance_days: -1 }, /tolerance/); bad({ ...PR, z_min: 0 }, /z_min/); bad({ ...PR, min_points: 0 }, /min_points/); bad({ ...PR, unit: '' }, /unit/);
  assert.throws(() => P.trajectoryDifference(t, [...REF, pat('t', 1, 2)], PR), /twice/);
  assert.throws(() => P.trajectoryDifference(t, [...REF, REF[0]], PR), /twice/);
  assert.throws(() => P.trajectoryDifference({ id: 't', readings: [{ t: '2020-01-01', value: 'x', unit: U }] }, REF, PR), /finite/);
});
