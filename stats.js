// VibeRounds Pattern Analytics: crude statistics for pattern kinds (row C1, plan 5.2, PD-9). Pure functions, no database.
// Crude, unadjusted measures only. They describe counts in this dataset; they do not show cause or clinical value.
// - table2x2: support, confidence, lift, odds ratio with 95% CI (Woolf; Haldane +0.5 on every cell when any cell is 0)
// - fisherExact: two-sided exact p from the hypergeometric distribution (probabilities <= the observed one)
// - bhFdr: Benjamini-Hochberg adjusted p-values (q) in the input order
// - signTest: exact two-sided binomial test at 0.5 (ties are left out by the caller)
// - median, mad, robustZ: median, median absolute deviation, and (x - median) / (1.4826 * MAD)
// Self-test: node stats.js --selftest
'use strict';

const Z95 = 1.959964;           // standard normal quantile for a two-sided 95% interval
const MAD_SCALE = 1.4826;       // makes MAD comparable to a standard deviation for normal data

const isCount = (x) => Number.isInteger(x) && x >= 0;

// 2x2 table over patients: a = A and B, b = A only, c = B only, d = neither.
function table2x2(a, b, c, d) {
  if (![a, b, c, d].every(isCount)) throw new Error('2x2 cells must be whole numbers, 0 or more');
  const n = a + b + c + d, nA = a + b, nB = a + c;
  const corrected = a === 0 || b === 0 || c === 0 || d === 0;
  const k = corrected ? 0.5 : 0;
  const A = a + k, B = b + k, C = c + k, D = d + k;
  const or = n > 0 && (B * C > 0) ? (A * D) / (B * C) : null;
  let ci = null;
  if (or !== null && A > 0 && D > 0) {
    const se = Math.sqrt(1 / A + 1 / B + 1 / C + 1 / D);
    ci = [Math.exp(Math.log(or) - Z95 * se), Math.exp(Math.log(or) + Z95 * se)];
  }
  return {
    n, a, b, c, d,
    support: n ? a / n : null,                                   // share of all patients with both
    confidence: nA ? a / nA : null,                              // share of A patients that also have B
    lift: nA && nB && n ? (a / nA) / (nB / n) : null,            // confidence over the share of all patients with B
    odds_ratio: or, or_ci95: ci, haldane_corrected: corrected
  };
}

// log(k!) for k = 0..n, summed once per call
function logFact(n) { const f = new Float64Array(n + 1); for (let i = 2; i <= n; i++) f[i] = f[i - 1] + Math.log(i); return f; }

// Two-sided Fisher exact p for [[a, b], [c, d]]: the sum of all table probabilities not larger than the observed one (relative tolerance 1e-7).
function fisherExact(a, b, c, d) {
  if (![a, b, c, d].every(isCount)) throw new Error('2x2 cells must be whole numbers, 0 or more');
  const n = a + b + c + d;
  if (n === 0) return null;
  const r1 = a + b, c1 = a + c, lf = logFact(n);
  const logP = (x) => lf[r1] + lf[n - r1] + lf[c1] + lf[n - c1] - lf[n] - lf[x] - lf[r1 - x] - lf[c1 - x] - lf[n - r1 - c1 + x];
  const lo = Math.max(0, r1 + c1 - n), hi = Math.min(r1, c1), obs = logP(a);
  let p = 0;
  for (let x = lo; x <= hi; x++) { const lp = logP(x); if (lp <= obs + 1e-7) p += Math.exp(lp); }
  return Math.min(1, p);
}

// Benjamini-Hochberg: q_i = min over j >= rank(i) of p_(j) * m / j, never above 1. Output keeps the input order.
function bhFdr(pValues) {
  const m = pValues.length;
  if (!pValues.every((p) => typeof p === 'number' && p >= 0 && p <= 1)) throw new Error('p-values must be numbers from 0 to 1');
  const idx = pValues.map((p, i) => i).sort((x, y) => pValues[x] - pValues[y]);
  const q = new Array(m);
  let prev = 1;
  for (let r = m; r >= 1; r--) { const i = idx[r - 1]; prev = Math.min(prev, pValues[i] * m / r); q[i] = prev; }
  return q;
}

// Exact two-sided sign test: pos and neg are the counts of ordered pairs in each direction (ties excluded). p = min(1, 2 * P(X <= min)).
function signTest(pos, neg) {
  if (!isCount(pos) || !isCount(neg)) throw new Error('sign counts must be whole numbers, 0 or more');
  const n = pos + neg;
  if (n === 0) return 1;
  const lf = logFact(n), k = Math.min(pos, neg);
  let tail = 0;
  for (let x = 0; x <= k; x++) tail += Math.exp(lf[n] - lf[x] - lf[n - x] - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

const clean = (xs) => { if (!Array.isArray(xs) || !xs.every((x) => typeof x === 'number' && Number.isFinite(x))) throw new Error('values must be finite numbers'); return xs; };
function median(xs) {
  clean(xs);
  if (!xs.length) return null;
  const s = [...xs].sort((p, q) => p - q), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
// Median absolute deviation, unscaled.
function mad(xs) { const m = median(xs); return m === null ? null : median(xs.map((x) => Math.abs(x - m))); }
// Robust z-score; null when the MAD is 0 or there are no values (no spread to scale by).
function robustZ(x, xs) { const m = median(xs), s = mad(xs); return m === null || !s ? null : (x - m) / (MAD_SCALE * s); }

module.exports = { Z95, MAD_SCALE, table2x2, fisherExact, bhFdr, signTest, median, mad, robustZ };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const near = (x, y, tol = 1e-9, msg) => assert.ok(Math.abs(x - y) <= tol, `${msg || ''} ${x} vs ${y}`);
  // 2x2, hand computed: (16, 4, 4, 16): n 40, support 16/40, confidence 16/20, lift 0.8 / 0.5, OR 256/16, SE sqrt(0.625)
  const t = table2x2(16, 4, 4, 16);
  near(t.support, 0.4); near(t.confidence, 0.8); near(t.lift, 1.6); near(t.odds_ratio, 16);
  near(t.or_ci95[0], 3.3977, 1e-3); near(t.or_ci95[1], 75.345, 1e-2); assert.strictEqual(t.haldane_corrected, false);
  // independent pair: OR 1, lift 1
  const u = table2x2(10, 10, 10, 10); near(u.odds_ratio, 1); near(u.lift, 1);
  // zero cell: +0.5 on every cell, (5.5*5.5)/(0.5*0.5) = 121
  const z = table2x2(5, 0, 0, 5); near(z.odds_ratio, 121); assert.strictEqual(z.haldane_corrected, true); near(z.or_ci95[0], 2.0169, 1e-3);
  assert.strictEqual(z.a, 5);   // raw counts stay as given
  assert.strictEqual(table2x2(0, 0, 0, 0).odds_ratio, null); assert.strictEqual(table2x2(0, 0, 3, 7).confidence, null);
  assert.throws(() => table2x2(1, -1, 0, 0)); assert.throws(() => table2x2(1.5, 0, 0, 0));
  // Fisher: tea tasting [[3,1],[1,3]] two-sided 34/70; [[5,0],[0,5]] 2/252; balanced table 1; [[1,0],[0,1]] 1
  near(fisherExact(3, 1, 1, 3), 34 / 70, 1e-12); near(fisherExact(5, 0, 0, 5), 2 / 252, 1e-12);
  near(fisherExact(10, 10, 10, 10), 1, 1e-12); near(fisherExact(1, 0, 0, 1), 1, 1e-12); assert.strictEqual(fisherExact(0, 0, 0, 0), null);
  near(fisherExact(8, 2, 1, 5), 5 / 143, 1e-12);   // checked by hand with binomial coefficients in test/stats.test.js
  // BH: [0.01, 0.04, 0.03, 0.005], m 4 -> [0.02, 0.04, 0.04, 0.02]; the step-up rule lowers earlier values
  bhFdr([0.01, 0.04, 0.03, 0.005]).forEach((v, i) => near(v, [0.02, 0.04, 0.04, 0.02][i], 1e-12));
  bhFdr([0.01, 0.02, 0.021]).forEach((v) => near(v, 0.021, 1e-12));
  assert.deepStrictEqual(bhFdr([]), []); near(bhFdr([0.9, 0.8])[0], 0.9, 1e-12); assert.throws(() => bhFdr([1.2]));
  // sign test: 9 vs 1 -> 2 * 11/1024; 5 vs 0 -> 2/32; 5 vs 5 -> 1; none -> 1
  near(signTest(9, 1), 22 / 1024, 1e-12); near(signTest(1, 9), 22 / 1024, 1e-12); near(signTest(5, 0), 0.0625, 1e-12); near(signTest(5, 5), 1, 1e-12); assert.strictEqual(signTest(0, 0), 1);
  // median, MAD, robust z
  assert.strictEqual(median([3, 1, 2]), 2); assert.strictEqual(median([1, 2, 3, 4]), 2.5); assert.strictEqual(median([]), null);
  assert.strictEqual(mad([1, 2, 3, 4, 100]), 1);   // median 3; deviations 2 1 0 1 97; median 1
  near(robustZ(100, [1, 2, 3, 4, 100]), 97 / 1.4826, 1e-9); assert.strictEqual(robustZ(5, [2, 2, 2]), null);
  assert.throws(() => median([1, NaN]));
  console.log('stats.js selftest: ok');
}
