// Row C11b tests: DEMO_PARAMS and readRunParams (pure). Also checks that every miner accepts what readRunParams returns, so the stored parameters are the ones the miners read.
// Run: node --test test/run-params.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { KINDS, DEMO_PARAMS, readRunParams } = require('../run');
const A = require('../miner-assoc');
const S = require('../miner-seq');
const T = require('../miner-temporal');
const Z = require('../miner-anomaly');

const ALL = { temporal: { unit: 'mg/dL' }, numeric: { unit_a: 'mg/dL', unit_b: 'kg' }, outlier: { kind: 'value', unit: 'mg/dL' } };

test('all seven kinds with only the data-specific settings given: demo values, nothing changed, every threshold present', () => {
  const r = readRunParams(KINDS, ALL);
  assert.deepStrictEqual([r.kinds, r.demo_values, r.changed], [[...KINDS], true, []]);
  assert.deepStrictEqual(r.params.association, { min_exposed: 20, min_cell: 5, q_max: 0.05, lift_min: 1.5, lift_max: 0.67, max_candidates: 5000 });
  assert.deepStrictEqual(r.params.rate, { window_days: 365, min_usable_time_share: 0.7, min_usable: 20, q_max: 0.05, lift_min: 1.5, lift_max: 0.67 });   // 70% rule, plan 5.2
  assert.deepStrictEqual([r.params.temporal.unit, r.params.outlier.kind, r.params.outlier.z_min, r.params.sequence.window_days], ['mg/dL', 'value', 3.5, 365]);
});

test('the demo values are frozen, and the result is a new object that does not change the input or the demo values', () => {
  assert.ok(Object.isFrozen(DEMO_PARAMS) && Object.isFrozen(DEMO_PARAMS.association));
  const input = { association: { q_max: 0.01 } }, copy = JSON.parse(JSON.stringify(input));
  const r = readRunParams(['association'], input);
  r.params.association.q_max = 0.9;
  assert.deepStrictEqual(input, copy);
  assert.strictEqual(DEMO_PARAMS.association.q_max, 0.05);
});

test('a changed threshold turns demo_values off and is listed as kind.name; the data-specific settings never count as changes', () => {
  const r = readRunParams(['association', 'rare', 'temporal'], { association: { q_max: 0.01, min_exposed: 30 }, rare: { rare_ratio: 0.1 }, temporal: { unit: 'x', window_days: 90, allow_kind_pairs: [['onset', 'effective']] } });
  assert.strictEqual(r.demo_values, false);
  assert.deepStrictEqual([...r.changed].sort(), ['association.min_exposed', 'association.q_max', 'rare.rare_ratio', 'temporal.window_days']);
  assert.deepStrictEqual(r.params.temporal.allow_kind_pairs, [['onset', 'effective']]);
  assert.strictEqual(readRunParams(['rare'], { rare: { rare_ratio: 0.25 } }).demo_values, true);   // giving the demo value itself is not a change
});

test('refused: no kinds, unknown or repeated kind, a block for a kind that is not in the run, an unread name (typo), a block that is not an object', () => {
  assert.throws(() => readRunParams([], {}), /at least one/);
  assert.throws(() => readRunParams('association', {}), /list/);
  assert.throws(() => readRunParams(['nope'], {}), /unknown kind/);
  assert.throws(() => readRunParams(['rare', 'rare'], {}), /twice/);
  assert.throws(() => readRunParams(['rare'], { association: {} }), /not in this run/);
  assert.throws(() => readRunParams(['rare'], { rarity: {} }), /not a kind/);
  assert.throws(() => readRunParams(['association'], { association: { q_mx: 0.01 } }), /association\.q_mx is not read/);
  assert.throws(() => readRunParams(['association'], { association: 5 }), /object/);
  assert.throws(() => readRunParams(['association'], 5), /object/);
});

test('refused: values out of range, and a small-cell limit under 5 is refused, not raised', () => {
  const bad = (kind, name, v, re) => assert.throws(() => readRunParams([kind], { [kind]: { ...(ALL[kind] || {}), [name]: v } }), re, `${kind}.${name}=${v}`);
  bad('association', 'min_cell', 4, /5 or more/); bad('sequence', 'min_cell', 0, /5 or more/); bad('unexpected', 'min_cell', 4, /5 or more/);
  bad('temporal', 'min_pairs', 4, /5 or more/); bad('rate', 'min_usable', 1, /5 or more/); bad('outlier', 'min_n', 4, /5 or more/);
  bad('association', 'q_max', 0, /q_max/); bad('association', 'q_max', 1.1, /q_max/); bad('association', 'lift_min', 1, /lift_min/); bad('association', 'lift_max', 1, /lift_max/);
  bad('sequence', 'direction_min', 0.5, /direction_min/); bad('sequence', 'window_days', 1.5, /window_days/); bad('rate', 'min_usable_time_share', 0, /min_usable_time_share/);
  bad('rare', 'rare_ratio', 1.5, /rare_ratio/); bad('rare', 'min_expected', 0, /min_expected/); bad('unexpected', 'min_residual', -1, /min_residual/);
  bad('outlier', 'z_min', 0, /z_min/); bad('outlier', 'kind', 'range', /kind/); bad('association', 'max_candidates', 20001, /max_candidates/); bad('association', 'q_max', '0.05', /q_max/);
  bad('temporal', 'allow_kind_pairs', [['onset']], /allow_kind_pairs/); bad('temporal', 'tolerance', -1, /tolerance/); bad('rare', 'max_items', 0, /max_items/);
});

test('the data-specific settings are required: no unit for temporal, no kind or unit for outlier', () => {
  assert.throws(() => readRunParams(['temporal'], {}), /temporal\.unit is required/);
  assert.throws(() => readRunParams(['temporal'], { temporal: { unit: ' ' } }), /unit/);
  assert.throws(() => readRunParams(['outlier'], { outlier: { unit: 'mg' } }), /outlier\.kind is required/);
  assert.throws(() => readRunParams(['outlier'], { outlier: { kind: 'value' } }), /outlier\.unit is required/);
});

test('every miner accepts the stored parameters: the parameter names match what each one reads', () => {
  const P = readRunParams(KINDS, ALL).params;
  const counts = { n: 100, both: 30, a_only: 10, b_only: 10, neither: 50 };
  const rule = A.applyCellRule(counts, P.association), stats = A.assocStats(rule);
  assert.strictEqual(A.assignStatus({ pair: 'x', rule, stats, q: 0.001 }, P.association).status, 'supported');
  assert.strictEqual(A.candidates([{ system: 'S', code: 'a', patients: 50 }, { system: 'S', code: 'b', patients: 40 }], { mode: 'all' }, P.association, { max_candidates: P.association.max_candidates }).total_pairs, 1);
  const order = S.applyOrderCellRule({ n: 100, both_present: 45, a_then_b: 30, b_then_a: 10, same_day: 5, neither: 0, no_time: 0, kind_mismatch: 0, too_coarse: 0 }, P.sequence);
  assert.strictEqual(order.ok, true);
  assert.strictEqual(S.seqStatus({ pair: 'x', rule: order, stats: S.seqStats(order), q: 0.001 }, P.sequence).status, 'supported');
  assert.deepStrictEqual(T.patientWindows(null, [], P.temporal).anchor_status, 'no_anchor');
  assert.strictEqual(T.rateStatus({ time_ok: true, p: 0.001, q: 0.001, ratio: 2 }, P.rate).status, 'supported');
  assert.deepStrictEqual(T.eventRates([], P.rate).time_ok, false);
  const ready = A.applyCellRule(counts, P.unexpected);
  assert.ok(Z.rankUnexpected([{ pair: 'x', rule: ready }], P.unexpected).items);
  assert.ok(Z.rareCombinations([{ pair: 'x', counts }], P.rare).items);
  assert.strictEqual(Z.patientOutliers([], P.outlier).status, 'insufficient_data');
});

// ---- O4a: the cascade kind ----
const M = require('../miner-cascade');
const { runDiscovery, DATA_SPECIFIC } = require('../run');

test('O4a cascade: demo values, no gap given, nothing changed (mode mixed, row O5b)', () => {
  const r = readRunParams(['cascade'], {});
  assert.deepStrictEqual(r.params.cascade, { min_patients: 20, max_length: 4, window_days: 365, max_patterns: 500, min_cell: 5, q_max: 0.05, mode: 'mixed' });
  assert.deepStrictEqual([r.demo_values, r.changed], [true, []]);
  assert.ok(KINDS.includes('cascade') && Object.isFrozen(DEMO_PARAMS.cascade) && !('min_gap_days' in DEMO_PARAMS.cascade));
  assert.ok(!DATA_SPECIFIC.has('cascade.min_gap_days'));
});

test('O4a cascade: a given gap or threshold is listed as changed; both gaps are checked together', () => {
  const r = readRunParams(['cascade'], { cascade: { max_gap_days: 30, min_gap_days: 2, max_length: 3, q_max: 0.01 } });
  assert.deepStrictEqual([r.demo_values, r.changed.sort()], [false, ['cascade.max_gap_days', 'cascade.max_length', 'cascade.min_gap_days', 'cascade.q_max']]);
  assert.deepStrictEqual([r.params.cascade.min_gap_days, r.params.cascade.max_gap_days], [2, 30]);
  assert.strictEqual(readRunParams(['cascade'], { cascade: { max_gap_days: 0, min_gap_days: 0 } }).params.cascade.max_gap_days, 0);
  assert.throws(() => readRunParams(['cascade'], { cascade: { min_gap_days: 9, max_gap_days: 3 } }), /not be below/);
});

test('O4a cascade: typos, out-of-range values and small-cell limits under 5 are refused, not raised', () => {
  for (const [bad, re] of [[{ min_patient: 20 }, /min_patient is not read/], [{ min_patients: 4 }, /min_patients must be/], [{ min_cell: 3 }, /min_cell must be/], [{ max_length: 11 }, /max_length/], [{ max_length: 0 }, /max_length/],
    [{ window_days: 0 }, /window_days/], [{ max_patterns: 5001 }, /max_patterns/], [{ q_max: 0 }, /q_max/], [{ q_max: 1.5 }, /q_max/], [{ min_gap_days: -1 }, /min_gap_days/], [{ max_gap_days: 2.5 }, /max_gap_days/]]) {
    assert.throws(() => readRunParams(['cascade'], { cascade: bad }), re, JSON.stringify(bad));
  }
  assert.throws(() => readRunParams(['association'], { cascade: {} }), /cascade is not in this run's kinds/);
});

test('O4a cascade: the miner functions accept the stored parameters (names match what they read)', () => {
  const P = readRunParams(['cascade'], { cascade: { max_gap_days: 20 } }).params.cascade;
  const D = (n) => `2020-01-${String(n).padStart(2, '0')}`;
  const seqs = Array.from({ length: 25 }, () => [{ elements: ['a'], t: D(1), t_precision: 'day' }, { elements: ['b'], t: D(5), t_precision: 'day' }]);
  const r = M.prefixSpan(seqs, P);   // reads min_patients, max_length, min_gap_days, max_gap_days
  assert.deepStrictEqual([r.min_patients, r.max_length, r.max_gap_days, r.patterns.map((x) => x.pattern.join('>'))], [20, 4, 20, ['a', 'b', 'a>b']]);
  assert.strictEqual(M.cascadeTree(r, P).max_patterns, 500);   // reads max_patterns
});

test('O4a: a kind with no runner is refused by runDiscovery, never run as an empty group', async () => {
  const calls = [];
  const registry = { progress: () => true, partial: () => {}, shouldStop: () => false, finish: (id, x) => calls.push(['finish', x]), fail: (id, code) => calls.push(['fail', code]) };
  const db = { query: async () => { calls.push(['db']); return { rows: [] }; } };
  await runDiscovery({ registry, id: 'j1', db, run: { batches: ['demo'], run_by: 'u' }, params: { ...readRunParams(['cascade'], {}), kinds: ['bogus'] }, source: {}, logger: { error() {} } });
  assert.deepStrictEqual(calls, [['fail', 'BAD_RUN']]);   // no run record was started
});
