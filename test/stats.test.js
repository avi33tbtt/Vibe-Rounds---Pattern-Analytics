// Row C1 tests: crude statistics against hand-computed values. Run: node --test test/stats.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const S = require('../stats');
const near = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) <= tol, `${x} vs ${y}`);

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'stats.js'), '--selftest']).toString(), /selftest: ok/);
});

test('the planted fixture tables give the planted odds ratios (16 and 1)', () => {
  near(S.table2x2(16, 4, 4, 16).odds_ratio, 16);
  near(S.table2x2(10, 10, 10, 10).odds_ratio, 1);
  assert.ok(S.table2x2(16, 4, 4, 16).or_ci95[0] > 1);        // planted effect: interval excludes 1
  const n = S.table2x2(10, 10, 10, 10).or_ci95; assert.ok(n[0] < 1 && n[1] > 1);   // no effect: interval holds 1
});

test('Fisher: hand-computed hypergeometric sums', () => {
  // [[8,2],[1,5]]: row1 10, col1 9, n 16; P(x) = C(10,x) C(6,9-x) / C(16,9) with C(16,9) = 11440
  // x=8: 45*6=270 ; x=9: 10*1=10 ; x=3: 120*1=120 ; x=4: 210*6=1260 (above 270) -> p = (270+10+120)/11440 = 400/11440 = 5/143
  near(S.fisherExact(8, 2, 1, 5), 400 / 11440, 1e-12);
  near(S.fisherExact(3, 1, 1, 3), 34 / 70, 1e-12);
  near(S.fisherExact(5, 0, 0, 5), 2 / 252, 1e-12);
  near(S.fisherExact(2, 8, 5, 3), S.fisherExact(5, 3, 2, 8), 1e-12);   // swapping the rows does not change p
});

test('BH-FDR keeps input order, never exceeds 1, never falls below p', () => {
  const p = [0.001, 0.2, 0.04, 0.5, 0.03], q = S.bhFdr(p);
  // sorted 0.001 0.03 0.04 0.2 0.5 -> x5 /1, x5/2, x5/3, x5/4, x5/5 = 0.005 0.075 0.0667 0.25 0.5 -> from the end min: 0.005 0.0667 0.0667 0.25 0.5
  [0.005, 0.25, 0.2 / 3, 0.5, 0.2 / 3].forEach((v, i) => near(q[i], v, 1e-12));
  q.forEach((v, i) => { assert.ok(v >= p[i] && v <= 1); });
  near(S.bhFdr([0.9])[0], 0.9);
});

test('sign test and robust measures, hand computed', () => {
  near(S.signTest(8, 2), 2 * (1 + 10 + 45) / 1024, 1e-12);   // 2 * (C(10,0)+C(10,1)+C(10,2)) / 2^10
  assert.strictEqual(S.signTest(0, 0), 1);
  assert.strictEqual(S.median([5, 1, 9, 3]), 4);
  assert.strictEqual(S.mad([1, 2, 3, 4, 100]), 1);
  near(S.robustZ(100, [1, 2, 3, 4, 100]), 97 / 1.4826, 1e-9);
  assert.strictEqual(S.robustZ(1, [4, 4, 4]), null);
});

test('inputs that cannot be counted are refused, not guessed', () => {
  assert.throws(() => S.table2x2(-1, 0, 0, 0)); assert.throws(() => S.fisherExact(1, 2, 3, 0.5));
  assert.throws(() => S.bhFdr([2])); assert.throws(() => S.signTest(1, -1)); assert.throws(() => S.median(['a']));
});
