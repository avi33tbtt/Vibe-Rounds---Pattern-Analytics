// VibeRounds Pattern Analytics: unexpected and rare pairs, part 1a (row C9a, plan 5.2, PD-9). Pure: no database, no patient data, no new SQL.
// pairExpected(ready) works on ONE pair that passed applyCellRule (miner-assoc.js, ok: true), using the 2x2 patient counts of pairCounts (C3b).
// Cells: a = both, b = A only, c = B only, d = neither; n = a + b + c + d. Expected counts come from the marginals: expected a = (a + b)(a + c) / n; the other three cells likewise.
// residual = (observed a - expected a) / sqrt(expected a): the Pearson standardised residual of the "both" cell. direction: 'more' (together more often than expected), 'less', or 'as_expected' (equal).
// low_expected is true when any of the four expected cells is under 5 (the residual is then a weak guide, and later rows list such items after the others).
// These describe counts in this dataset: descriptive, no cause, a lead to look at and never a finding (PD-9). Ranking and the multiple-testing step are C9b, rare combinations C9c, the small-cell display rule C9d.
// Row C9b: rankUnexpected(items, params) lists the pairs that occur together more or less often than expected. items: one per candidate pair, { pair, rule: applyCellRule result } (pair is { a, b } of { system, code }, or a text key).
// A pair is TESTED when rule.ok is true; the others are counted as untested with their reasons and never enter the multiple-testing count. For every tested pair: pairExpected (C9a), Fisher exact p (stats.js), and q by Benjamini-Hochberg over ALL tested pairs (PD-11),
// whether or not they are kept, so the list never makes q look better. Kept: abs residual at least params.min_residual and q below params.q_max. Rank: abs residual high to low, then key; items with low_expected are flagged and listed after the others (same order).
// Cap: params.max_items; truncated says if the cap cut the list. All thresholds are passed in (demo values live in the run, never here). Returns { tests, untested, kept, truncated, items }. Counts are the plain cells: the small-cell display rule for these items is C9d. Input is not changed.
// Self-test: node miner-anomaly.js --selftest
'use strict';

const { fisherExact, bhFdr } = require('./stats');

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

const C = (x, y) => (x < y ? -1 : x > y ? 1 : 0);   // byte order, like COLLATE "C"
const el = (e) => `${e.system}|${e.code}`;
function keyOf(pair) {
  if (typeof pair === 'string' && pair.trim() !== '') return pair;
  if (isObj(pair) && isObj(pair.a) && isObj(pair.b)) { const x = el(pair.a), y = el(pair.b); return C(x, y) <= 0 ? `${x}~${y}` : `${y}~${x}`; }
  return bad('each item needs a pair ({ a, b } of system and code, or a text key)');
}

function rankUnexpected(items, params) {
  const p = isObj(params) ? params : {};
  if (!Array.isArray(items)) bad('items must be a list');
  if (typeof p.min_residual !== 'number' || !(p.min_residual >= 0)) bad('params.min_residual must be a number, 0 or more');
  if (typeof p.q_max !== 'number' || !(p.q_max > 0 && p.q_max <= 1)) bad('params.q_max must be a number above 0 and up to 1');
  if (!Number.isInteger(p.max_items) || p.max_items < 1) bad('params.max_items must be a whole number, 1 or more');
  const tested = [], untested = [];
  for (const it of items) {
    if (!isObj(it) || !isObj(it.rule)) bad('each item needs { pair, rule }');
    const key = keyOf(it.pair);
    if (it.rule.ok === true) tested.push({ pair: it.pair, key, e: pairExpected(it.rule) });
    else untested.push({ pair: it.pair, key, reasons: Array.isArray(it.rule.reasons) ? it.rule.reasons.slice() : [] });
  }
  const ps = tested.map((t) => fisherExact(t.e.cells.a, t.e.cells.b, t.e.cells.c, t.e.cells.d));
  const qs = bhFdr(ps);
  const rows = tested.map((t, i) => ({ pair: t.pair, key: t.key, cells: t.e.cells, n: t.e.n, observed: t.e.observed, expected: t.e.expected, residual: t.e.residual,
    direction: t.e.direction, low_expected: t.e.low_expected, p: ps[i], q: qs[i] }));
  const kept = rows.filter((r) => Math.abs(r.residual) >= p.min_residual && r.q < p.q_max);
  kept.sort((x, y) => (x.low_expected - y.low_expected) || (Math.abs(y.residual) - Math.abs(x.residual)) || C(x.key, y.key));
  return { tests: tested.length, untested, kept: kept.length, truncated: kept.length > p.max_items, items: kept.slice(0, p.max_items) };
}

module.exports = { pairExpected, rankUnexpected, LOW_EXPECTED };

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
  const mk = (k, ...c) => ({ pair: k, rule: ready(...c) });
  const rk = rankUnexpected([mk('w', 10, 20, 20, 40), mk('lo', 5, 5, 5, 200), mk('less', 5, 35, 35, 25), mk('more', 30, 10, 10, 50), mk('small', 2, 28, 5, 45)], { min_residual: 2, q_max: 0.05, max_items: 10 });
  assert.deepStrictEqual([rk.tests, rk.untested.length, rk.items.map((i) => i.key)], [4, 1, ['more', 'less', 'lo']]);
  console.log('miner-anomaly self-test ok');
}
