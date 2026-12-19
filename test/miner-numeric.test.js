// Row O6 tests: numeric change relationships (Pearson, Spearman on within-patient changes, units checked, small-cell rule). Pure, no database.
// Run: node --test test/miner-numeric.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { numericChanges, pearson, spearman, relation, applyNumericCellRule, ranks } = require('../miner-numeric');

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const side = (a, b, ua = 'mg/dL', ub = ua) => ({ pre: a === null ? null : { value: a, unit: ua }, post: b === null ? null : { value: b, unit: ub } });
const U = { unit_a: 'mg/dL', unit_b: '%' };
const pat = (a, b) => ({ a: a && side(a[0], a[1], 'mg/dL'), b: b && side(b[0], b[1], '%') });
const X = [1, 3, 2, 6, 5, 9, 8, 12, 11, 10], Y = [2, 1, 4, 3, 7, 6, 9, 8, 12, 15];

test('Pearson and Spearman agree with the reference values (scipy), p and the Fisher interval', () => {
  let r = pearson([1, 2, 3, 4, 5], [2, 4, 5, 4, 5]); near(r.r, 0.7745966692414835); near(r.p, 0.1240270626575546); assert.strictEqual(r.ci95.length, 2);
  r = pearson(X, Y); near(r.r, 0.7734962706625857); near(r.p, 0.008671306342107585); near(r.ci95[0], 0.2804557176278045, 1e-4); near(r.ci95[1], 0.9435842251356226, 1e-4);
  r = spearman([1, 2, 3, 4, 5], [2, 4, 5, 4, 5]); near(r.r, 0.7378647873726218); near(r.p, 0.15461852312844926, 1e-9);   // t approximation, tied ranks
  r = spearman(X, Y); near(r.r, 0.7696969696969697); near(r.p, 0.009221952722215994, 1e-9); assert.strictEqual(r.p_method, 't_test_approx');
});
test('ranks give ties the average rank; perfect order gives r of 1 or -1 and p of 0; too few or constant series give null with a reason', () => {
  assert.deepStrictEqual(ranks([10, 20, 20, 5]), [2, 3.5, 3.5, 1]);
  assert.deepStrictEqual([spearman([1, 2, 3, 4], [10, 20, 30, 40]).r, spearman([1, 2, 3, 4], [10, 20, 30, 40]).p, pearson([1, 2, 3], [3, 2, 1]).r], [1, 0, -1]);
  assert.deepStrictEqual([pearson([1, 2], [1, 2]).reason, pearson([1, 2], [1, 2]).r, pearson([4, 4, 4], [1, 2, 3]).reason, spearman([1, 2, 3], [5, 5, 5]).p], ['too_few', null, 'constant', null]);
  assert.throws(() => pearson([1, 2, 3], [1, 2]), /same length/); assert.throws(() => pearson([1, 'a', 3], [1, 2, 3]), /finite numbers/);
});
test('numericChanges: pairs need both changes; the rest are counted, never dropped; change is post minus pre rounded', () => {
  const c = numericChanges([pat([8, 7], [7, 6.5]), pat([9, 9.1], [8, 8]), pat([5, 6], null), pat(null, [3, 4]), pat([1, null], [2, 3]), { a: null, b: null }, pat([0.1, 0.3], [1, 1.5])], U);
  assert.deepStrictEqual([c.n_patients, c.n_pairs, c.only_a, c.only_b, c.neither], [7, 3, 1, 2, 1]);
  assert.strictEqual(c.n_pairs + c.only_a + c.only_b + c.neither, c.n_patients);
  assert.deepStrictEqual([c.x, c.y], [[-1, 0.1, 0.2], [-0.5, 0, 0.5]]);
});
test('units are checked, never converted: another unit, a missing unit param or a bad shape is refused', () => {
  assert.throws(() => numericChanges([{ a: side(1, 2, 'mg/dL', 'mmol/L'), b: null }], U), /never converted/);
  assert.throws(() => numericChanges([{ a: null, b: side(1, 2, 'mg/dL') }], U), /patients\[0\]\.b\.pre\.unit must be %/);
  assert.throws(() => numericChanges([], { unit_a: 'mg/dL' }), /unit_a and params\.unit_b/);
  assert.throws(() => numericChanges({}, U), /must be a list/); assert.throws(() => numericChanges([null], U), /must be \{ a, b \}/);
  assert.throws(() => numericChanges([{ a: { pre: { value: NaN, unit: 'mg/dL' }, post: null }, b: null }], U), /finite number/);
});
test('relation: counts and both correlations of the changes, with no per-patient data in the answer', () => {
  const pats = X.map((x, i) => pat([0, x], [0, Y[i]])).concat([pat([1, 2], null), { a: null, b: null }]);
  const r = relation(pats, U);
  assert.deepStrictEqual([r.n_patients, r.n_pairs, r.only_a, r.only_b, r.neither, r.unit_a, r.unit_b], [12, 10, 1, 0, 1, 'mg/dL', '%']);
  near(r.pearson.r, 0.7734962706625857); near(r.spearman.r, 0.7696969696969697); assert.ok(!('x' in r) && !('y' in r));
});
test('cell rule: ok with the statistics; too few pairs and constant change are insufficient_data with null statistics; min_pairs is never under 5', () => {
  const pats = X.map((x, i) => pat([0, x], [0, Y[i]])).concat([pat([1, 2], null), pat([1, 2], null), pat([1, 2], null), pat([1, 2], null), pat([1, 2], null), pat(null, [1, 2]), pat(null, [1, 2]), pat(null, [1, 2]), pat(null, [1, 2]), pat(null, [1, 2]), { a: null, b: null }, { a: null, b: null }, { a: null, b: null }, { a: null, b: null }, { a: null, b: null }]);
  const r = relation(pats, U), ok = applyNumericCellRule(r, { min_pairs: 1 });
  assert.deepStrictEqual([ok.ok, ok.status, ok.min_pairs, ok.cells, ok.n_patients, ok.table], [true, null, 5, { n_pairs: 10 }, 25, { n_pairs: 10, only_a: 5, only_b: 5, neither: 5 }]);
  near(ok.pearson.r, 0.7734962706625857); assert.deepStrictEqual(Object.keys(ok.spearman), ['n', 'r', 'p', 'ci95', 'p_method']);
  const few = applyNumericCellRule(relation(pats.slice(0, 4), U), { min_pairs: 1 }, { mask: false });
  assert.deepStrictEqual([few.ok, few.status, few.reasons, few.pearson, few.spearman, few.cells, few.table.n_pairs], [false, 'insufficient_data', ['too_few_pairs'], null, null, null, 4]);
  assert.strictEqual(applyNumericCellRule(r, { min_pairs: 11 }).reasons[0], 'too_few_pairs');
  const flat = applyNumericCellRule(relation(Array.from({ length: 6 }, (_, i) => pat([0, 1], [0, i])), U), { min_pairs: 5 });
  assert.deepStrictEqual([flat.status, flat.reasons, flat.pearson], ['insufficient_data', ['constant_change'], null]);
  assert.throws(() => applyNumericCellRule(r, { min_pairs: 0 }), /min_pairs/); assert.throws(() => applyNumericCellRule({ ...r, n_pairs: 9 }, { min_pairs: 1 }), /do not add up/);
});
test('mask: a count under 5 shows as <5 (a 0 too); one hidden count hides n_patients and every statistic; the owner view (mask false) shows them', () => {
  const pats = X.map((x, i) => pat([0, x], [0, Y[i]])).concat([pat([1, 2], null), pat([1, 2], null), pat([1, 2], null)]);
  const r = relation(pats, U), m = applyNumericCellRule(r, { min_pairs: 5 }), o = applyNumericCellRule(r, { min_pairs: 5 }, { mask: false });
  assert.deepStrictEqual([m.table.only_a, m.table.only_b, m.table.neither, m.n_patients, m.pearson, m.spearman, m.ok], ['<5', '<5', '<5', null, null, null, true]);
  assert.deepStrictEqual([o.table.only_a, o.table.only_b, o.n_patients], [3, 0, 13]); near(o.pearson.r, 0.7734962706625857);
  assert.ok(!JSON.stringify(m).includes('"only_b":0'));
});
