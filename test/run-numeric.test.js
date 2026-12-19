// Row O6d tests: the numeric kind in run.js (settings in readRunParams, runNumeric: cell rule, BH q on the Spearman p, status, masking). A fake source gives aggregate rows: no database.
// Run: node --test test/run-numeric.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { runNumeric, readRunParams, DEMO_PARAMS, KINDS, DATA_SPECIFIC } = require('../run');

const AN = { system: 'S', code: 'dm2' }, el = (c) => ({ system: 'S', code: c });
const block = (over) => readRunParams(['numeric'], { numeric: { unit_a: '%', unit_b: 'kg', ...over } }).params.numeric;
const row = (n_pairs, sp, pe = sp, left = [10, 10, 10]) => ({ n_patients: n_pairs + left[0] + left[1] + left[2], n_pairs, only_a: left[0], only_b: left[1], neither: left[2], pearson_r: pe, spearman_r: sp });
const rows = { strong: row(40, 0.7, 0.72), none: row(40, 0.05, 0.02), small_r: row(400, 0.2, 0.19), few: row(3, null), flat: row(40, null), hide: row(40, 0.7, 0.72, [3, 10, 10]) };
const source = (seen) => ({ numeric: async (anchor, a, b, params) => { if (seen) seen.push({ anchor, a, b, params }); return rows[a.code]; } });
const T = (...names) => names.map((n) => ({ anchor: AN, a: el(n), b: el('weight') }));

test('settings: numeric is a kind with demo values; the units are required, never defaulted; allow_kind_pairs is optional; changes are listed', () => {
  assert.ok(KINDS.includes('numeric'));
  assert.deepStrictEqual(DEMO_PARAMS.numeric, { window_days: 365, min_pairs: 20, q_max: 0.05, r_min: 0.3 });
  const r = readRunParams(['numeric'], { numeric: { unit_a: '%', unit_b: 'kg' } });
  assert.deepStrictEqual([r.demo_values, r.changed, r.params.numeric.unit_a, r.params.numeric.allow_kind_pairs], [true, [], '%', undefined]);
  assert.throws(() => readRunParams(['numeric'], { numeric: { unit_a: '%' } }), /numeric\.unit_b is required/); assert.throws(() => readRunParams(['numeric'], {}), /numeric\.unit_a is required/);
  assert.deepStrictEqual(readRunParams(['numeric'], { numeric: { unit_a: '%', unit_b: 'kg', r_min: 0.5, min_pairs: 30, allow_kind_pairs: [['onset', 'effective']] } }).changed, ['numeric.min_pairs', 'numeric.r_min']);
  assert.throws(() => readRunParams(['numeric'], { numeric: { unit_a: '%', unit_b: 'kg', min_pairs: 4 } }), /min_pairs must be/); assert.throws(() => readRunParams(['numeric'], { numeric: { unit_a: '%', unit_b: 'kg', r_min: 1.5 } }), /r_min/);
  assert.throws(() => readRunParams(['numeric'], { numeric: { unit_a: '%', unit_b: 'kg', tolerance: 1 } }), /not read by the numeric miner/);
  assert.ok(['numeric.unit_a', 'numeric.unit_b', 'numeric.allow_kind_pairs'].every((k) => DATA_SPECIFIC.has(k)));
});
test('per target: cell rule, BH q over the tested targets, status from q and r; the targets that cannot be tested are listed untested with their reason', async () => {
  const seen = [], progress = [];
  const r = await runNumeric(source(seen), block({}), { targets: T('strong', 'none', 'small_r', 'few', 'flat'), onProgress: (d, n) => progress.push([d, n]) });
  assert.deepStrictEqual([r.kind, r.tests, r.untested.length, r.items.length], ['numeric', 3, 2, 5]);
  assert.deepStrictEqual(r.items.map((x) => x.status), ['supported', 'unsupported', 'weak', 'insufficient_data', 'insufficient_data']);
  assert.deepStrictEqual(r.items.map((x) => x.reasons), [[], ['q above q_max', 'correlation below r_min'], ['correlation below r_min'], ['too_few_pairs'], ['constant_change']]);
  assert.deepStrictEqual(r.items.map((x) => x.q === null), [false, false, false, true, true]);
  assert.ok(r.items[0].q <= 0.05 && r.items[1].q > 0.05 && r.items[2].q <= 0.05);
  assert.deepStrictEqual([r.items[0].stats.direction, r.items[0].stats.spearman.r, r.items[0].stats.pearson.r, r.items[0].stats.cells], ['positive', 0.7, 0.72, { n_pairs: 40 }]);
  assert.strictEqual(r.items[3].stats, null); assert.deepStrictEqual([r.items[0].unit_a, r.items[0].unit_b, r.items[0].anchor], ['%', 'kg', AN]);
  assert.deepStrictEqual([progress.length, progress[4]], [5, [5, 5]]); assert.deepStrictEqual(seen[0].params.unit_a, '%');
});
test('q is the BH value over the tested targets on the Spearman p (the m of finishRun), and a negative correlation says negative', async () => {
  const { bhFdr } = require('../stats'), { numericSummaryOf } = require('../miner-numeric');
  rows.neg = row(40, -0.6, -0.5);
  const r = await runNumeric(source(), block({}), { targets: T('strong', 'none', 'neg') });
  const ps = ['strong', 'none', 'neg'].map((k) => numericSummaryOf(rows[k], { unit_a: '%', unit_b: 'kg' }).spearman.p), q = bhFdr(ps);
  r.items.forEach((x, i) => assert.ok(Math.abs(x.q - q[i]) < 1e-12)); assert.strictEqual(r.tests, 3); assert.strictEqual(r.items[2].stats.direction, 'negative');
});
test('mask: a count under 5 shows as <5, the stats and q are hidden with it, the status still rests on the true counts; mask false (owner) shows all and the summary', async () => {
  const m = await runNumeric(source(), block({}), { targets: T('hide') }), it = m.items[0];
  assert.deepStrictEqual([it.rule.table.only_a, it.rule.n_patients, it.stats, it.q, it.status, m.tests], ['<5', null, null, null, 'supported', 1]);
  assert.ok(!('summary' in it)); assert.ok(!JSON.stringify(m).includes('"only_a":3'));
  const o = (await runNumeric(source(), block({}), { targets: T('hide'), mask: false })).items[0];
  assert.deepStrictEqual([o.rule.table.only_a, o.rule.n_patients, o.stats.spearman.r, typeof o.q, o.summary.only_a], [3, 63, 0.7, 'number', 3]);
});
test('refusals: no source method, no targets, a target without both labs, a bad block, and a cancel between targets', async () => {
  await assert.rejects(runNumeric({}, block({}), { targets: T('strong') }), /source needs numeric/); await assert.rejects(runNumeric(source(), null, { targets: T('strong') }), /numeric block/);
  await assert.rejects(runNumeric(source(), block({}), {}), /at least one \{ anchor, a, b \}/); await assert.rejects(runNumeric(source(), block({}), { targets: [{ anchor: AN, a: el('strong') }] }), /an anchor and the elements a and b/);
  await assert.rejects(runNumeric({ numeric: async () => ({ n_patients: 5 }) }, block({}), { targets: T('strong') }), /whole number|add up/);
  let n = 0; await assert.rejects(runNumeric(source(), block({}), { targets: T('strong', 'none'), isCancelled: () => n++ > 0 }), (e) => e.code === 'cancelled');
});
test('the numeric miner accepts the stored block: its names are the names readRunParams stores', () => {
  const N = require('../miner-numeric'), P = readRunParams(KINDS, { temporal: { unit: 'mg/dL' }, numeric: { unit_a: '%', unit_b: 'kg' }, outlier: { kind: 'value', unit: 'mg/dL' } }).params.numeric;
  assert.deepStrictEqual(Object.keys(P).sort(), ['min_pairs', 'q_max', 'r_min', 'unit_a', 'unit_b', 'window_days']);
  assert.doesNotThrow(() => N.numericQuery('demo', AN, el('a'), el('b'), P)); assert.strictEqual(N.applyNumericCellRule(N.numericSummaryOf(rows.strong, P), P).ok, true);
});
