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

// ---- Row C9b: rankUnexpected ----
const { rankUnexpected } = require('../miner-anomaly');
const { fisherExact, bhFdr } = require('../stats');
const mk = (k, ...c) => ({ pair: k, rule: ready(...c) });
const P = { min_residual: 2, q_max: 0.05, max_items: 10 };
const set = () => [mk('w', 10, 20, 20, 40), mk('lo', 5, 5, 5, 200), mk('less', 5, 35, 35, 25), mk('more', 30, 10, 10, 50), mk('small', 2, 28, 5, 45)];

test('rank: abs residual high to low, low_expected listed after the others even with a larger residual; weak and untested pairs left out', () => {
  const r = rankUnexpected(set(), P);
  assert.deepStrictEqual(r.items.map((i) => i.key), ['more', 'less', 'lo']);
  assert.deepStrictEqual(r.items.map((i) => i.low_expected), [false, false, true]);
  assert.ok(Math.abs(r.items[0].residual - 3.5) < 1e-12 && Math.abs(r.items[1].residual + 2.75) < 1e-12);
  assert.deepStrictEqual([r.items[0].direction, r.items[1].direction, r.kept, r.truncated], ['more', 'less', 3, false]);
});

test('tests counts only pairs that passed the small-cell rule; the untested are listed with reasons and do not change q', () => {
  const r = rankUnexpected(set(), P), without = rankUnexpected(set().slice(0, 4), P);
  assert.strictEqual(r.tests, 4);
  assert.deepStrictEqual([r.untested.length, r.untested[0].key, r.untested[0].reasons.includes('small_cell')], [1, 'small', true]);
  assert.deepStrictEqual(r.items.map((i) => i.q), without.items.map((i) => i.q));
});

test('p is Fisher exact and q is Benjamini-Hochberg over every tested pair, kept or not', () => {
  const r = rankUnexpected(set(), { min_residual: 0, q_max: 1, max_items: 10 });
  const tables = [[10, 20, 20, 40], [5, 5, 5, 200], [5, 35, 35, 25], [30, 10, 10, 50]];
  const ps = tables.map((t) => fisherExact(...t)), qs = bhFdr(ps), byKey = { w: 0, lo: 1, less: 2, more: 3 };
  for (const i of r.items) { assert.strictEqual(i.p, ps[byKey[i.key]]); assert.strictEqual(i.q, qs[byKey[i.key]]); }
  assert.ok(rankUnexpected([mk('more', 30, 10, 10, 50)], P).items[0].q === ps[3]);   // one test: q equals p
});

test('thresholds: min_residual and q_max both cut; ties in residual go by key; the cap says it truncated', () => {
  assert.deepStrictEqual(rankUnexpected(set(), { ...P, min_residual: 3 }).items.map((i) => i.key), ['more', 'lo']);
  assert.strictEqual(rankUnexpected(set(), { ...P, q_max: 1e-300 }).items.length, 0);
  const twin = rankUnexpected([mk('b2', 30, 10, 10, 50), mk('b1', 30, 10, 10, 50)], P);
  assert.deepStrictEqual(twin.items.map((i) => i.key), ['b1', 'b2']);
  const cap = rankUnexpected(set(), { ...P, max_items: 2 });
  assert.deepStrictEqual([cap.items.length, cap.kept, cap.truncated], [2, 3, true]);
});

test('pairs as { a, b } objects get an order-free key; bad params and bad items are refused; input is not changed', () => {
  const pair = { a: { system: 'S', code: 'z' }, b: { system: 'S', code: 'a' } };
  assert.strictEqual(rankUnexpected([{ pair, rule: ready(30, 10, 10, 50) }], P).items[0].key, 'S|a~S|z');
  const input = set(), copy = JSON.parse(JSON.stringify(input));
  rankUnexpected(input, P); assert.deepStrictEqual(input, copy);
  assert.throws(() => rankUnexpected(input, { ...P, q_max: 0 }), /q_max/);
  assert.throws(() => rankUnexpected(input, { ...P, max_items: 0 }), /max_items/);
  assert.throws(() => rankUnexpected(input, { q_max: 0.05, max_items: 5 }), /min_residual/);
  assert.throws(() => rankUnexpected([{ pair: 'x' }], P), /rule/);
});

// ---- Row C9c: rareCombinations ----
const { rareCombinations } = require('../miner-anomaly');
const raw = (k, both, a_only, b_only, neither) => ({ pair: k, counts: { n: both + a_only + b_only + neither, both, a_only, b_only, neither } });
const RP = { min_exposed: 20, rare_ratio: 0.25, min_expected: 5, max_items: 10 };
const rset = () => [raw('never', 0, 40, 40, 20), raw('few', 2, 38, 38, 22), raw('fine', 16, 24, 24, 36), raw('uncommon', 0, 5, 40, 55), raw('smallexp', 0, 20, 20, 60)];

test('rare: never_together first, then rare; a pair seen as often as expected is not listed; hand-checked expected 40 x 40 / 100 = 16', () => {
  const r = rareCombinations(rset(), RP);
  assert.deepStrictEqual(r.items.map((i) => i.key), ['never', 'few']);
  near(r.items[0].expected, 16); near(r.items[0].gap, 16); near(r.items[1].gap, 14); near(r.items[1].ratio, 2 / 16);
  assert.deepStrictEqual([r.items[0].never_together, r.items[1].never_together, r.items[0].cells, r.items[0].n], [true, false, { a: 0, b: 40, c: 40, d: 20 }, 100]);
  assert.deepStrictEqual([r.examined, r.listed, r.truncated], [5, 2, false]);
});

test('both elements must be common (min_exposed) and expected must be at least min_expected', () => {
  const r = rareCombinations(rset(), RP);
  assert.ok(!r.items.some((i) => i.key === 'uncommon'));     // A seen in only 5 patients
  assert.ok(!r.items.some((i) => i.key === 'smallexp'));
  assert.deepStrictEqual(rareCombinations([raw('smallexp', 0, 20, 20, 60)], { ...RP, min_expected: 4 }).listed, 1);     // expected 20 x 20 / 100 = 4, under min_expected 5
});

test('the ratio is inclusive at its limit, and a looser ratio lists more', () => {
  const edge = [raw('edge', 4, 36, 36, 24)];                  // expected 40 x 40 / 100 = 16, 0.25 x 16 = 4
  assert.strictEqual(rareCombinations(edge, RP).listed, 1);
  assert.strictEqual(rareCombinations([raw('edge', 5, 35, 35, 25)], RP).listed, 0);
  assert.strictEqual(rareCombinations([raw('edge', 5, 35, 35, 25)], { ...RP, rare_ratio: 0.5 }).listed, 1);
});

test('ties in gap go by key; the cap says it truncated and keeps the biggest gaps', () => {
  const t = rareCombinations([raw('b2', 0, 40, 40, 20), raw('b1', 0, 40, 40, 20), raw('big', 0, 60, 60, 80)], RP);
  assert.deepStrictEqual(t.items.map((i) => i.key), ['big', 'b1', 'b2']);
  const cap = rareCombinations([raw('b2', 0, 40, 40, 20), raw('b1', 0, 40, 40, 20), raw('big', 0, 60, 60, 80)], { ...RP, max_items: 2 });
  assert.deepStrictEqual([cap.items.map((i) => i.key), cap.listed, cap.truncated], [['big', 'b1'], 3, true]);
});

test('bad parameters, bad counts and bad items are refused; the input is not changed', () => {
  const input = rset(), copy = JSON.parse(JSON.stringify(input));
  rareCombinations(input, RP); assert.deepStrictEqual(input, copy);
  assert.throws(() => rareCombinations(input, { ...RP, rare_ratio: 1.5 }), /rare_ratio/);
  assert.throws(() => rareCombinations(input, { ...RP, min_expected: 0 }), /min_expected/);
  assert.throws(() => rareCombinations(input, { ...RP, min_exposed: 0 }), /min_exposed/);
  assert.throws(() => rareCombinations(input, { ...RP, max_items: 0 }), /max_items/);
  assert.throws(() => rareCombinations([{ pair: 'x', counts: { n: 10, both: 2, a_only: 3, b_only: 1, neither: 3 } }], RP), /add up/);
  assert.throws(() => rareCombinations([{ pair: 'x' }], RP), /counts/);
});

// ---- Row C9d: applyAnomalyCellRule ----
const { applyAnomalyCellRule } = require('../miner-anomaly');
const HIDDEN = ['n', 'observed', 'expected', 'expected_cells', 'residual', 'p', 'q', 'gap', 'ratio', 'exposed_a', 'exposed_b', 'low_expected', 'never_together'];
const rareItem = () => rareCombinations([raw('never', 0, 40, 40, 20)], RP).items[0];
const unexItem = () => rankUnexpected([mk('more', 30, 10, 10, 50)], P).items[0];

test('a rare item with a hidden observed count is still listed: key and table stay, every giveaway is null', () => {
  const m = applyAnomalyCellRule(rareItem(), {});
  assert.deepStrictEqual([m.key, m.table, m.hidden, m.masked], ['never', { a: '<5', b: 40, c: 40, d: 20 }, ['a'], true]);
  for (const k of HIDDEN) assert.strictEqual(m[k], null, k);
  assert.ok(!('cells' in m));
});

test('an unexpected item with a hidden cell loses expected, residual, p, q and the total, and keeps its direction', () => {
  const it = rankUnexpected([mk('x', 20, 10, 5, 45)], { min_residual: 0, q_max: 1, max_items: 5 }).items[0];
  const small = { ...it, cells: { a: 20, b: 4, c: 5, d: 45 } };
  const m = applyAnomalyCellRule(small, {});
  assert.deepStrictEqual([m.table, m.hidden, m.direction], [{ a: 20, b: '<5', c: 5, d: 45 }, ['b'], 'more']);
  for (const k of HIDDEN) assert.strictEqual(m[k], null, k);
});

test('no small cell: nothing is hidden and every number stays', () => {
  const it = unexItem(), m = applyAnomalyCellRule(it, {});
  assert.deepStrictEqual([m.table, m.hidden, m.masked], [{ a: 30, b: 10, c: 10, d: 50 }, [], true]);
  for (const k of HIDDEN) assert.strictEqual(m[k], it[k], k);
});

test('the minimum cell is never under 5; a higher params.min_cell hides more; a cell of exactly 5 is shown at 5', () => {
  const it = { ...unexItem(), cells: { a: 5, b: 10, c: 10, d: 50 } };
  assert.strictEqual(applyAnomalyCellRule(it, { min_cell: 1 }).table.a, 5);
  assert.strictEqual(applyAnomalyCellRule(it, { min_cell: 1 }).min_cell, 5);
  assert.deepStrictEqual(applyAnomalyCellRule(it, { min_cell: 8 }).hidden, ['a']);
  assert.throws(() => applyAnomalyCellRule(it, { min_cell: 0 }), /min_cell/);
});

test('owner view (mask: false) shows the real counts and numbers; the input is never changed', () => {
  const it = rareItem(), copy = JSON.parse(JSON.stringify(it));
  const m = applyAnomalyCellRule(it, {}, { mask: false });
  assert.deepStrictEqual([m.table.a, m.hidden, m.masked, m.never_together, m.expected], [0, [], false, true, 16]);
  applyAnomalyCellRule(it, {}); assert.deepStrictEqual(it, copy);
  assert.throws(() => applyAnomalyCellRule({}, {}), /cells/);
  assert.throws(() => applyAnomalyCellRule({ cells: { a: 1, b: 2, c: -1, d: 3 } }, {}), /whole numbers/);
});
