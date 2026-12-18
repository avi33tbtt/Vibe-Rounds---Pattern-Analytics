// Row C9a tests: pairExpected (expected from the marginals, standardised residual, direction, low_expected). Pure, hand-checked. Run: node --test test/miner-anomaly.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { applyCellRule } = require('../miner-assoc');
const { pairExpected } = require('../miner-anomaly');

const ready = (both, a_only, b_only, neither) => applyCellRule({ n: both + a_only + b_only + neither, both, a_only, b_only, neither }, { min_exposed: 5 });
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-12, `${x} is not ${y}`);

test('more often than expected: 20/10/5/45 has expected 9.375 and residual 10.625 over sqrt(9.375)', () => {
  const r = pairExpected(ready(20, 10, 5, 45));
  near(r.expected, 9.375); near(r.residual, 10.625 / Math.sqrt(9.375));
  assert.deepStrictEqual([r.observed, r.n, r.direction, r.low_expected], [20, 80, 'more', false]);
});

test('less often than expected: 10/20/30/40 has expected 12, residual minus 2 over sqrt(12), all four expected cells hand-checked', () => {
  const r = pairExpected(ready(10, 20, 30, 40));
  near(r.expected, 12); near(r.residual, -2 / Math.sqrt(12)); assert.strictEqual(r.direction, 'less');
  assert.deepStrictEqual(r.expected_cells, { a: 12, b: 18, c: 28, d: 42 });
});

test('exactly as expected: residual 0 and direction as_expected (independent table 10/20/20/40)', () => {
  const r = pairExpected(ready(10, 20, 20, 40));
  assert.deepStrictEqual([r.residual, r.direction], [0, 'as_expected']);
});

test('low_expected is set when any expected cell is under 5, and not at exactly 5', () => {
  assert.strictEqual(pairExpected(ready(5, 5, 5, 200)).low_expected, true);
  const edge = pairExpected(ready(5, 5, 5, 5));     // expected 5 in every cell
  assert.deepStrictEqual([edge.expected, edge.low_expected], [5, false]);
});

test('the four expected cells add up to the total, and the input is not changed', () => {
  const input = ready(20, 10, 5, 45), copy = JSON.parse(JSON.stringify(input));
  const r = pairExpected(input);
  near(r.expected_cells.a + r.expected_cells.b + r.expected_cells.c + r.expected_cells.d, 80);
  assert.deepStrictEqual(input, copy);
});

test('a pair that failed the small-cell rule, or anything else, is refused: no counts, no residual', () => {
  assert.throws(() => pairExpected(ready(2, 28, 5, 45)), /small-cell/);
  assert.throws(() => pairExpected(null), /small-cell/);
  assert.throws(() => pairExpected({ ok: true, cells: { a: 5, b: -1, c: 5, d: 5 } }), /whole numbers/);
});
