// VibeRounds Pattern Analytics: unexpected and rare pairs, part 1a (row C9a, plan 5.2, PD-9). Pure: no database, no patient data, no new SQL.
// pairExpected(ready) works on ONE pair that passed applyCellRule (miner-assoc.js, ok: true), using the 2x2 patient counts of pairCounts (C3b).
// Cells: a = both, b = A only, c = B only, d = neither; n = a + b + c + d. Expected counts come from the marginals: expected a = (a + b)(a + c) / n; the other three cells likewise.
// residual = (observed a - expected a) / sqrt(expected a): the Pearson standardised residual of the "both" cell. direction: 'more' (together more often than expected), 'less', or 'as_expected' (equal).
// low_expected is true when any of the four expected cells is under 5 (the residual is then a weak guide, and later rows list such items after the others).
// These describe counts in this dataset: descriptive, no cause, a lead to look at and never a finding (PD-9). Ranking and the multiple-testing step are C9b, rare combinations C9c, the small-cell display rule C9d.
// Self-test: node miner-anomaly.js --selftest
'use strict';

const LOW_EXPECTED = 5;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const SAME = 1e-9;   // relative tolerance for "as expected" (floating point only)

function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

function pairExpected(ready) {
  if (!isObj(ready) || ready.ok !== true || !isObj(ready.cells)) bad('pairExpected needs a pair that passed the small-cell rule (applyCellRule ok: true)');
  const { a, b, c, d } = ready.cells;
  if (![a, b, c, d].every((x) => Number.isInteger(x) && x >= 0)) bad('pairExpected: cells must be whole numbers, 0 or more');
  const n = a + b + c + d;
  if (n < 1) bad('pairExpected: no patients');
  const row1 = a + b, row2 = c + d, col1 = a + c, col2 = b + d;
  const expected = { a: row1 * col1 / n, b: row1 * col2 / n, c: row2 * col1 / n, d: row2 * col2 / n };
  if (!(expected.a > 0)) bad('pairExpected: expected count of the both cell is zero');   // cannot happen after the small-cell rule (every cell at least 5)
  const residual = (a - expected.a) / Math.sqrt(expected.a);
  const direction = Math.abs(a - expected.a) <= SAME * expected.a ? 'as_expected' : a > expected.a ? 'more' : 'less';
  const low_expected = Object.values(expected).some((x) => x < LOW_EXPECTED);
  return { cells: { a, b, c, d }, n, observed: a, expected: expected.a, expected_cells: expected, residual, direction, low_expected };
}

module.exports = { pairExpected, LOW_EXPECTED };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const { applyCellRule } = require('./miner-assoc');
  const ready = (both, a_only, b_only, neither) => applyCellRule({ n: both + a_only + b_only + neither, both, a_only, b_only, neither }, { min_exposed: 5 });
  const hi = pairExpected(ready(20, 10, 5, 45));          // expected 30 * 25 / 80 = 9.375
  assert.ok(Math.abs(hi.expected - 9.375) < 1e-12 && Math.abs(hi.residual - 10.625 / Math.sqrt(9.375)) < 1e-12);
  assert.deepStrictEqual([hi.direction, hi.low_expected, hi.n, hi.observed], ['more', false, 80, 20]);
  const lo = pairExpected(ready(10, 20, 30, 40));         // expected 30 * 40 / 100 = 12
  assert.ok(Math.abs(lo.expected - 12) < 1e-12 && Math.abs(lo.residual + 2 / Math.sqrt(12)) < 1e-12);
  assert.strictEqual(lo.direction, 'less');
  assert.strictEqual(pairExpected(ready(5, 5, 5, 200)).low_expected, true);
  assert.throws(() => pairExpected(ready(2, 28, 5, 45)), /small-cell/);
  console.log('miner-anomaly self-test ok');
}
