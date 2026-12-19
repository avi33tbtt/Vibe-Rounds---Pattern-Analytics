// Row Q3c tests: patientTrajectory joins the comparable group and the trajectory difference into one patient-scope result, masked by default (PD-26, PD-10). In memory only.
// Run: node --test test/miner-patient-trajectory-run.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../miner-patient');
const A = require('../miner-anomaly');

const U = 'mg/dL';
const rd = (t, value) => ({ t, value, unit: U });
const person = (id, birth, gender, change, encounters = 4) => ({ id, birth, gender, encounters, readings: [rd('2020-01-01', 10), rd('2020-03-31', 10 + change)] });
// six comparable women (65 and over) with changes 1, 2, 3, 1, 2, 4: median 2, MAD 1; a man and a young woman with huge changes who must NOT be in the reference
const REF = [['a', 1], ['b', 2], ['c', 3], ['d', 1], ['e', 2], ['f', 4]].map(([id, c], i) => person(id, `19${40 + i}-06-01`, 'female', c));
const OUT = [person('m', '1945-01-01', 'male', 500), person('y', '1995-01-01', 'female', 500)];
const T = person('t', '1950-05-05', 'female', 12);
const PR = { as_of: '2020-06-01', min_reference: 5, unit: U, offsets: [90], tolerance_days: 5, z_min: 3.5, min_points: 5 };

test('owner view: the target is set against the six comparable women only (the man and the young woman do not move the median)', () => {
  const r = P.patientTrajectory(T, [...REF, ...OUT, T], PR, { mask: false });
  assert.deepStrictEqual([r.status, r.stratum, r.reference_size, r.offsets_compared, r.flagged, r.masked], ['ok', 'female|65 and over', 6, 1, true, false]);
  const o = r.items[0];
  assert.deepStrictEqual([o.offset, o.target_change, o.median, o.mad, o.reference_n, o.direction], [90, 12, 2, 1, 6, 'high']);
  assert.ok(Math.abs(o.z - 10 / 1.4826) < 1e-9);
  assert.deepStrictEqual([r.scope, r.population_finding, r.result, r.kind], ['patient', false, 'needs_investigation', 'trajectory']);
  assert.strictEqual(P.patientTrajectory(person('t', '1950-05-05', 'female', 2), [...REF, ...OUT], PR, { mask: false }).flagged, false);
});

test('masked (default): counts only; no stratum, no flag, no items; a count under 5 shows <5', () => {
  const m = P.patientTrajectory(T, [...REF, ...OUT], PR);
  assert.deepStrictEqual([m.masked, m.status, m.stratum, m.flagged, m.items, m.reference_size, m.offsets_compared], [true, 'ok', null, null, null, 6, '<5']);
  const small = P.patientTrajectory(T, REF.slice(0, 3), PR);
  assert.deepStrictEqual([small.status, small.reference_size, small.offsets_compared, small.items], ['insufficient_reference', '<5', null, null]);
});

test('no comparison without a group: too small a reference, or a target with no age or sex; the reason is the status', () => {
  const few = P.patientTrajectory(T, REF.slice(0, 4), PR, { mask: false });
  assert.deepStrictEqual([few.status, few.items, few.flagged, few.reference_size], ['insufficient_reference', null, null, 4]);
  const unknown = P.patientTrajectory({ ...T, birth: null }, REF, PR, { mask: false });
  assert.deepStrictEqual([unknown.status, unknown.stratum, unknown.items], ['target_unknown', null, null]);
});

test('a reference patient with no readings still counts for the group but not for the comparison: min_points then stops it', () => {
  const bare = REF.map((x, i) => (i < 2 ? { ...x, readings: [] } : x));
  const r = P.patientTrajectory(T, bare, PR, { mask: false });
  assert.deepStrictEqual([r.status, r.offsets_compared, r.items[0].status, r.items[0].reference_n], ['ok', 0, 'insufficient_reference', 4]);
});

test('PD-26: no population fields, and the population ranking refuses it; the input is not changed', () => {
  const all = [...REF, ...OUT], before = JSON.stringify(all);
  const r = P.patientTrajectory(T, all, PR, { mask: false });
  for (const k of ['p', 'q', 'lift', 'supported', 'odds_ratio']) assert.ok(!(k in r) && !r.items.some((i) => k in i), k);
  assert.throws(() => A.rankUnexpected([r], { min_residual: 1, q_max: 0.05, max_items: 3 }), /rule/);
  assert.strictEqual(JSON.stringify(all), before);
  assert.throws(() => P.patientTrajectory(T, 'x', PR), /list/);
  assert.throws(() => P.patientTrajectory(T, all, { ...PR, offsets: [] }), /offsets/);
});
