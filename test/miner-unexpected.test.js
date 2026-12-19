// Row Q1 tests: unexpected pairs within age and sex strata, novelty ranking, and the crude pooled table as the baseline (miner-unexpected.js). In memory only: no database.
// Planted pairs (two strata of 200, "old" and "young"), numbers worked out by hand in the comments. Run: node --test test/miner-unexpected.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const M = require('../miner-assoc');
const U = require('../miner-unexpected');

const near = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) < tol, `${x} is not ${y}`);
const pair = (code) => ({ a: { system: 's', code: `A-${code}` }, b: { system: 's', code: `B-${code}` } });
const cnt = (n, both, a_only, b_only) => ({ n, both, a_only, b_only, neither: n - both - a_only - b_only });
const pool = (strata) => strata.reduce((t, s) => { for (const k of Object.keys(t)) t[k] += s.counts[k]; return t; }, { n: 0, both: 0, a_only: 0, b_only: 0, neither: 0 });
const mk = (code, strata) => ({ pair: pair(code), strata, rule: M.applyCellRule(pool(strata), { min_exposed: 20, min_cell: 5 }) });

// confounded: A and B are common in the old stratum (120 of 200 each) and rare in the young (20 of 200), independent inside each stratum.
// old: expected both 120*120/200 = 72, seen 72. young: 20*20/200 = 2, seen 2. Stratified observed 74 = expected 74, z = 0. Pooled: A = B = 140 of 400, expected 49, seen 74: crude z about 5.5.
const confounded = mk('conf', [{ stratum: 'female|65 and over', counts: cnt(200, 72, 48, 48) }, { stratum: 'female|18 to 44', counts: cnt(200, 2, 18, 18) }]);
// real: the same prevalences but together more often than expected inside each stratum: old 90 against 72, young 10 against 2. Stratified observed 100 against 74.
const real = mk('real', [{ stratum: 'female|65 and over', counts: cnt(200, 90, 30, 30) }, { stratum: 'female|18 to 44', counts: cnt(200, 10, 10, 10) }]);
// hidden (Simpson): inside each stratum A and B go together (20 against 12), but A is common where B is rare and the other way round, so the pooled table shows fewer than expected: 40 against 49, crude z about -2.
const hidden = mk('hid', [{ stratum: 'male|45 to 64', counts: cnt(200, 20, 100, 0) }, { stratum: 'female|45 to 64', counts: cnt(200, 20, 0, 100) }]);
const PARAMS = { min_z: 3, q_max: 0.05, max_items: 10, q_tiers: [1e-4, 0.05] };

test('stratifiedExpected on the real pair, by hand: observed 100, expected 74, variance 105120000 / 7960000, z = 26 over its square root', () => {
  const e = U.stratifiedExpected(real.strata, {});
  near(e.observed, 100); near(e.expected, 74); near(e.variance, 105120000 / 7960000); near(e.z, 26 / Math.sqrt(105120000 / 7960000));
  assert.deepStrictEqual([e.direction, e.strata_used, e.thin, e.uninformative], ['more', 2, 0, 0]);
  near(e.p, M.erfc(Math.abs(e.z) / Math.SQRT2));
  // the baseline is the same statistic on the pooled table: 140 of 400 each, expected 49, seen 100
  near(e.crude.expected, 49); near(e.crude.z, 51 / Math.sqrt(140 * 260 * 140 * 260 / (400 * 400 * 399))); assert.strictEqual(e.crude.n, 400);
});

test('baseline: the confounded pair is flagged by the crude table and gone within strata (z 0); the hidden pair is the other way round', () => {
  const c = U.stratifiedExpected(confounded.strata, {});
  near(c.observed, 74); near(c.expected, 74); assert.strictEqual(c.z, 0); assert.strictEqual(c.direction, 'as_expected');
  near(c.crude.expected, 49); assert.ok(c.crude.z > 5 && c.crude.z < 6, `crude z ${c.crude.z}`);
  const h = U.stratifiedExpected(hidden.strata, {});
  near(h.expected, 24); near(h.observed, 40); assert.strictEqual(h.crude.direction, 'less'); assert.ok(Math.abs(h.crude.z) < 3 && h.z > 5, `crude ${h.crude.z} strata ${h.z}`);
});

test('ranking keeps the real and the hidden pair, lists the confounded one as explained by strata, and says how each compares with the baseline', () => {
  const r = U.rankUnexpectedStrata([confounded, real, hidden], PARAMS, { mask: false });
  assert.strictEqual(r.tests, 3); assert.strictEqual(r.kept, 2); assert.strictEqual(r.truncated, false);
  const by = Object.fromEntries(r.items.map((i) => [i.key.split('~')[0].split('|')[1], i]));
  assert.strictEqual(by['A-real'].baseline.compared, 'same'); assert.strictEqual(by['A-hid'].baseline.compared, 'only_within_strata');
  assert.strictEqual(by['A-real'].direction, 'more'); assert.strictEqual(by['A-conf'], undefined);
  assert.strictEqual(r.explained.length, 1); assert.ok(r.explained[0].key.includes('A-conf')); assert.ok(r.explained[0].crude_z > 5); assert.strictEqual(r.explained[0].stratified_z, 0);
  // q is over all three tested pairs: the smallest p (real) is 3 times its p, never over the kept ones only
  near(by['A-real'].q, Math.min(1, by['A-real'].p * 3)); assert.ok(by['A-hid'].q >= by['A-real'].q);
});

test('rank: evidence tier first, then novelty, then abs z', () => {
  const unknown = U.rankUnexpectedStrata([real, hidden], PARAMS, { mask: false }).items.map((i) => i.key);
  assert.ok(unknown[0].includes('A-real') && unknown[1].includes('A-hid'), 'no known pairs: the stronger z first');
  // both in tier 0 (q under 1e-4): the pair nobody has yet comes first although its z is lower. Known as text key and as { a, b } both work.
  for (const known of [[pair('real')], [U.rankUnexpectedStrata([real], PARAMS, { mask: false }).items[0].key]]) {
    const r = U.rankUnexpectedStrata([real, hidden], { ...PARAMS, known }, { mask: false });
    assert.deepStrictEqual(r.items.map((i) => [i.key.includes('A-hid'), i.novel, i.evidence_tier]), [[true, true, 0], [false, false, 0]]);
  }
  // a tighter tier cut puts the hidden pair (q about 1e-7) in tier 1: evidence now beats novelty, the known real pair stays first
  const t = U.rankUnexpectedStrata([real, hidden], { ...PARAMS, known: [pair('real')], q_tiers: [1e-9, 0.05] }, { mask: false });
  assert.deepStrictEqual(t.items.map((i) => [i.key.includes('A-real'), i.evidence_tier]), [[true, 0], [false, 1]]);
});

test('thin strata are left out and counted; strata where A or B is all or none are uninformative; a pair with nothing left is untested', () => {
  const e = U.stratifiedExpected([...real.strata, { stratum: 'unknown|unknown', counts: cnt(4, 2, 1, 1) }, { stratum: 'male|18 to 44', counts: cnt(30, 6, 24, 0) }], {});
  assert.deepStrictEqual([e.strata_used, e.thin, e.uninformative], [2, 1, 1]);
  near(e.observed, 100); near(e.z, 26 / Math.sqrt(105120000 / 7960000));   // the left-out strata change nothing
  assert.deepStrictEqual(e.strata.map((s) => [s.stratum, s.state]), [['female|18 to 44', 'used'], ['female|65 and over', 'used'], ['male|18 to 44', 'uninformative'], ['unknown|unknown', 'thin']]);
  assert.strictEqual(U.stratifiedExpected(real.strata, { min_stratum_n: 300 }).strata_used, 0);   // the minimum can be raised, never lowered under 5
  assert.strictEqual(U.stratifiedExpected([{ stratum: 'x', counts: cnt(4, 2, 1, 1) }], { min_stratum_n: 1 }).thin, 1);
  const none = { pair: pair('none'), rule: { ok: true, cells: { a: 9, b: 9, c: 9, d: 9 } }, strata: [{ stratum: 'x', counts: cnt(4, 2, 1, 1) }] };
  const small = { pair: pair('small'), rule: { ok: false, reasons: ['a cell is under 5'] }, strata: real.strata };
  const r = U.rankUnexpectedStrata([real, none, small], PARAMS);
  assert.strictEqual(r.tests, 1); assert.deepStrictEqual(r.untested.map((u) => u.key.includes('A-none') || u.key.includes('A-small')), [true, true]);
  assert.deepStrictEqual(r.untested[1].reasons, ['a cell is under 5']);
});

test('small cells (PD-10): a stratum under 5 shows <5 and the total goes; the owner view shows the numbers; the input is not changed', () => {
  const masked = mk('msk', [{ stratum: 'female|65 and over', counts: cnt(200, 90, 30, 30) }, { stratum: 'female|18 to 44', counts: cnt(200, 4, 16, 16) }]);
  const before = JSON.stringify(masked);
  const m = U.rankUnexpectedStrata([masked], PARAMS).items[0], o = U.rankUnexpectedStrata([masked], PARAMS, { mask: false }).items[0];
  assert.strictEqual(JSON.stringify(masked), before);
  assert.deepStrictEqual([m.masked, m.hidden_strata, m.n], [true, true, null]);
  assert.deepStrictEqual(m.strata.map((s) => [s.stratum, s.n, s.both]), [['female|18 to 44', 200, '<5'], ['female|65 and over', 200, 90]]);
  assert.deepStrictEqual(o.strata.map((s) => s.both), [4, 90]); assert.strictEqual(o.n, 400); assert.strictEqual(o.masked, undefined);
  const plain = U.rankUnexpectedStrata([real], PARAMS).items[0];
  assert.deepStrictEqual([plain.hidden_strata, plain.n], [false, 400]);
});

test('the cap keeps the best and says it cut; bad input is refused with a clear message', () => {
  const r = U.rankUnexpectedStrata([real, hidden], { ...PARAMS, max_items: 1 }, { mask: false });
  assert.deepStrictEqual([r.kept, r.truncated, r.items.length], [2, true, 1]);
  const bad = (params, re) => assert.throws(() => U.rankUnexpectedStrata([real], params), re);
  bad({ ...PARAMS, min_z: -1 }, /min_z/); bad({ ...PARAMS, q_max: 0 }, /q_max/); bad({ ...PARAMS, max_items: 0 }, /max_items/);
  bad({ ...PARAMS, q_tiers: [0.05, 0.01] }, /ascending/); bad({ ...PARAMS, q_tiers: undefined }, /q_tiers/); bad({ ...PARAMS, known: 'x' }, /known/);
  assert.throws(() => U.rankUnexpectedStrata([{ pair: pair('x') }], PARAMS), /rule/);
  assert.throws(() => U.stratifiedExpected([{ stratum: 'x', counts: { n: 5, both: 1, a_only: 1, b_only: 1, neither: 1 } }], {}), /add up/);
  assert.throws(() => U.stratifiedExpected([{ stratum: '', counts: cnt(10, 2, 2, 2) }], {}), /stratum/);
});

test('stratumOf: age band and sex as the strata of cascade-strata, "unknown" for a missing value', () => {
  assert.strictEqual(U.stratumOf({ birth: '1950-06-01', gender: 'Female' }, '2020-01-01').key, 'female|65 and over');
  assert.strictEqual(U.stratumOf({ birth: '2010-01-01', gender: 'male' }, '2020-01-01').key, 'male|under 18');
  assert.strictEqual(U.stratumOf({ birth: '1974-03-01' }, '2020-01-01').key, 'unknown|45 to 64');
  assert.strictEqual(U.stratumOf({ gender: 'other' }, '2020-01-01').key, 'other|unknown');
});
