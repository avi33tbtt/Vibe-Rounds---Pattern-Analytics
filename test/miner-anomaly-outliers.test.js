// Row C10 tests: patientOutliers (value and interval outliers on median and MAD), hand-checked. Pure, no database. Run: node --test test/miner-anomaly-outliers.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { patientOutliers } = require('../miner-anomaly');

const mk = (vals, unit = 'mg') => vals.map((v, i) => ({ id: `p${i}`, value: v, unit }));
const V = { kind: 'value', unit: 'mg', z_min: 3.5, min_n: 5, max_items: 5 };
const OWN = { mask: false };
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} is not ${y}`);
const base = [10, 11, 12, 13, 14, 15, 16, 17, 100];     // median 14, deviations 0 1 1 2 2 3 3 4 86, MAD 2, z of 100 = 86 / (1.4826 x 2)

test('one far value is flagged: median 14, MAD 2, robust z 86 over (1.4826 x 2), direction high; the rest are not', () => {
  const r = patientOutliers(mk(base), V, OWN);
  assert.deepStrictEqual([r.status, r.median, r.mad, r.flagged, r.result], ['ok', 14, 2, 1, 'needs_investigation']);
  assert.deepStrictEqual([r.items[0].id, r.items[0].value, r.items[0].direction], ['p8', 100, 'high']);
  near(r.items[0].z, 86 / (1.4826 * 2));
});

test('low outliers are flagged too, ranked by abs z then id; the cap says it truncated', () => {
  const r = patientOutliers(mk([-60, 10, 11, 12, 13, 14, 15, 16, 17, 100]), V, OWN);
  assert.deepStrictEqual(r.items.map((i) => [i.id, i.direction]), [['p9', 'high'], ['p0', 'low']]);
  const c = patientOutliers(mk([-60, 10, 11, 12, 13, 14, 15, 16, 17, 100]), { ...V, max_items: 1 }, OWN);
  assert.deepStrictEqual([c.items.length, c.flagged, c.truncated], [1, 2, true]);
  assert.strictEqual(patientOutliers(mk(base), { ...V, z_min: 40 }, OWN).flagged, 0);
});

test('no spread (MAD 0): nobody is flagged and the status says so; too few usable patients: insufficient_data', () => {
  const flat = patientOutliers(mk([5, 5, 5, 5, 5, 5, 9]), V, OWN);
  assert.deepStrictEqual([flat.status, flat.flagged, flat.items, flat.median], ['no_spread', 0, [], 5]);
  const few = patientOutliers(mk([1, 2, 3, 100]), V, OWN);
  assert.deepStrictEqual([few.status, few.flagged, few.median, few.min_n], ['insufficient_data', 0, null, 5]);
  assert.strictEqual(patientOutliers(mk([1, 2, 3, 100]), { ...V, min_n: 1 }, OWN).status, 'insufficient_data');   // the minimum is never under 5
});

test('values with a missing value or another unit are counted and left out, never converted', () => {
  const items = [...mk(base), { id: 'x1', value: null, unit: 'mg' }, { id: 'x2', value: 3, unit: 'g' }, { id: 'x3', unit: 'mg' }];
  const r = patientOutliers(items, V, OWN);
  assert.deepStrictEqual(r.counts, { examined: 12, usable: 9, no_value: 2, unit_mismatch: 1 });
  assert.deepStrictEqual(r.items.map((i) => i.id), ['p8']);
});

test('interval kind: days between two events, same robust method; a negative interval or a unit other than days is refused', () => {
  const days = mk([30, 31, 32, 33, 34, 35, 36, 37, 400], 'days');
  const r = patientOutliers(days, { kind: 'interval', unit: 'days', z_min: 3.5, min_n: 5, max_items: 5 }, OWN);
  assert.deepStrictEqual([r.kind, r.median, r.mad, r.items.map((i) => i.id)], ['interval', 34, 2, ['p8']]);
  near(r.items[0].z, 366 / (1.4826 * 2));
  assert.throws(() => patientOutliers(mk([30, -1, 32, 33, 34, 35], 'days'), { kind: 'interval', unit: 'days', z_min: 3, min_n: 5, max_items: 5 }), /negative/);
  assert.throws(() => patientOutliers(days, { kind: 'interval', unit: 'weeks', z_min: 3, min_n: 5, max_items: 5 }), /days/);
});

test('masked view (the default): no id, value, median, MAD or z leaves; the flagged count under 5 shows <5; small side counts are hidden and examined is left out', () => {
  const r = patientOutliers(mk(base), V), text = JSON.stringify(r);
  assert.deepStrictEqual([r.masked, r.items, r.median, r.mad, r.truncated, r.flagged, r.status], [true, null, null, null, null, '<5', 'ok']);
  assert.deepStrictEqual(r.counts, { examined: null, usable: 9, no_value: '<5', unit_mismatch: '<5' });
  assert.ok(!/p8|100|"z"/.test(text));
  assert.strictEqual(patientOutliers(mk([1, 2, 3, 100]), V).counts.usable, '<5');
});

test('masked view with 5 or more of each side count shows them; the owner view is a new object and the input is not changed', () => {
  const items = [...mk(base), ...Array.from({ length: 5 }, (_, i) => ({ id: `n${i}`, value: null, unit: 'mg' })), ...Array.from({ length: 5 }, (_, i) => ({ id: `u${i}`, value: 1, unit: 'g' }))];
  const copy = JSON.parse(JSON.stringify(items));
  assert.deepStrictEqual(patientOutliers(items, V).counts, { examined: 19, usable: 9, no_value: 5, unit_mismatch: 5 });
  patientOutliers(items, V, OWN); assert.deepStrictEqual(items, copy);
});

test('bad parameters and bad items are refused', () => {
  const ok = mk(base);
  for (const [k, v, re] of [['kind', 'x', /kind/], ['unit', '', /unit/], ['z_min', 0, /z_min/], ['min_n', 0, /min_n/], ['max_items', 0, /max_items/]]) assert.throws(() => patientOutliers(ok, { ...V, [k]: v }), re, k);
  assert.throws(() => patientOutliers([{ value: 1, unit: 'mg' }], V), /id/);
  assert.throws(() => patientOutliers([{ id: 'a', value: 'x', unit: 'mg' }], V), /finite/);
  assert.throws(() => patientOutliers('no', V), /list/);
});
