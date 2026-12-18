// Row C4d tests: the association miner (candidates, counts, small-cell rule, stats, q, status) run on the planted fixture, against expected.json. Counts are built in memory from the bundle: no database.
// Run: node --test test/miner-assoc-planted.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const M = require('../miner-assoc');
const { MIN_CELL } = require('../cascade-strength');

const DIR = path.join(__dirname, 'fixtures', 'planted');
const bundle = JSON.parse(fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'));
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const res = bundle.entry.map((e) => e.resource).filter((r) => r.resourceType !== 'Patient');
const pat = (r) => r.subject.reference.replace('Patient/', '');

// One element per system and code, with the set of patients that have it (patients, never events).
const els = new Map();
for (const r of res) {
  const c = r.code.coding[0], k = `${c.system}|${c.code}`;
  if (!els.has(k)) els.set(k, { system: c.system, code: c.code, set: new Set() });
  els.get(k).set.add(pat(r));
}
const dictionary = [...els.values()].map((e) => ({ resource: 'Any', system: e.system, code: e.code, display: '', count: e.set.size, patients: e.set.size }));
const setOf = (e) => els.get(`${e.system}|${e.code}`).set;
const countsOfPair = (p) => {
  const A = setOf(p.a), B = setOf(p.b), both = [...A].filter((x) => B.has(x)).length;
  return { n: X.patients, both, a_only: A.size - both, b_only: B.size - both, neither: X.patients - A.size - B.size + both };
};
const PARAMS = { min_exposed: 20, min_cell: 5, q_max: 0.05, lift_min: 1.5, lift_max: 0.67 };

function run(minExposed) {
  const params = { ...PARAMS, min_exposed: minExposed };
  const cand = M.candidates(dictionary, { mode: 'all' }, params);
  const items = cand.candidates.map((pair) => {
    const counts = countsOfPair(pair), rule = M.applyCellRule(counts, params);
    return { pair, counts, rule, stats: rule.ok ? M.assocStats(rule) : null };
  });
  const adj = M.adjustRun(items);
  const rows = adj.items.map((it) => ({ ...it, st: M.assignStatus(it, params) }));
  return { cand, adj, rows };
}
const find = (rows, x, y) => rows.find((r) => [r.pair.a.code, r.pair.b.code].sort().join() === [x, y].sort().join());
const code = (k) => X.codes[k].code, LOINC = X.association_dm2_hba1c.loinc;
const cells = (t) => ({ a: t.a_and_b, b: t.a_only, c: t.b_only, d: t.neither });

test('candidates at 20 exposed: the four elements with 20 patients give 6 pairs; smaller elements start none', () => {
  const { cand } = run(20);
  assert.strictEqual(cand.total_pairs, 6);
  const have = new Set(cand.candidates.flatMap((c) => [c.a.code, c.b.code]));
  assert.deepStrictEqual([...have].sort(), [code('dm2'), code('rhinitis'), code('sprain'), LOINC].sort());
  for (const k of ['obesity', 'htn', 'ckd', 'fever', 'hypothermia']) assert.ok(!have.has(code(k)), k);
});

test('counts built from the bundle match expected.json for the planted and the no-effect pairs', () => {
  const { rows } = run(20);
  assert.deepStrictEqual(find(rows, code('dm2'), LOINC).counts, { n: 40, both: 16, a_only: 4, b_only: 4, neither: 16 });
  const t = X.association_dm2_hba1c.table, c = find(rows, code('dm2'), LOINC).counts;
  assert.deepStrictEqual([c.both, c.a_only, c.b_only, c.neither], [t.a_and_b, t.a_only, t.b_only, t.neither]);
  const nt = X.no_effect_rhinitis_sprain.table, n = find(rows, code('rhinitis'), code('sprain')).counts;
  assert.deepStrictEqual([n.both, n.a_only, n.b_only, n.neither], [nt.a_and_b, nt.a_only, nt.b_only, nt.neither]);
});

test('no-effect pair (rhinitis, sprain): odds ratio 1, lift 1, p 1, q 1, never supported (expected.json must_not_be_supported)', () => {
  const r = find(run(20).rows, code('rhinitis'), code('sprain'));
  assert.strictEqual(X.no_effect_rhinitis_sprain.must_not_be_supported, true);
  assert.deepStrictEqual([r.stats.odds_ratio, r.stats.lift, r.stats.p, r.q], [X.no_effect_rhinitis_sprain.odds_ratio, 1, 1, 1]);
  assert.strictEqual(r.st.status, 'unsupported');
});

test('the planted DM2 with HbA1c pair: the small-cell rule (PD-10) decides, and it is never weakened to make the plant show', () => {
  const r = find(run(20).rows, code('dm2'), LOINC), t = X.association_dm2_hba1c.table;
  const smallest = Math.min(t.a_and_b, t.a_only, t.b_only, t.neither);
  if (smallest < MIN_CELL) {
    assert.deepStrictEqual([r.rule.ok, r.st.status, r.stats, r.q, r.rule.reasons], [false, 'insufficient_data', null, null, ['small_cell']]);
    assert.deepStrictEqual([r.rule.table.b, r.rule.table.c, r.rule.table.a, r.rule.n], ['<5', '<5', 16, null]);   // small cells hidden, no total
  } else {
    assert.deepStrictEqual([r.rule.ok, r.st.status], [true, 'supported']);
  }
});

test('statistics of the planted table, worked out on its own: odds ratio 16, lift 1.6, Fisher p small (the numbers the rule keeps from view)', () => {
  const s = M.assocStats({ ok: true, cells: cells(X.association_dm2_hba1c.table) });   // statistics only: shows what the plant is worth, not a status
  assert.strictEqual(s.odds_ratio, X.association_dm2_hba1c.odds_ratio);
  assert.ok(Math.abs(s.lift - 1.6) < 1e-12);
  assert.deepStrictEqual([s.p_method, s.direction], ['fisher_exact', 'positive']);
  assert.ok(s.p < 0.001, String(s.p));
});

test('the run: tests are the pairs that passed the rule, the planted pair is listed as untested, q is BH over the rest', () => {
  const { adj, rows } = run(20);
  assert.strictEqual(adj.tests, 5);
  assert.deepStrictEqual(adj.untested.map((u) => u.reasons), [['small_cell']]);
  const tested = rows.filter((r) => r.stats);
  tested.forEach((r) => assert.ok(r.q >= r.stats.p && r.q <= 1));
  const hb = find(rows, LOINC, code('rhinitis'));   // 14, 6, 6, 14: lift 1.4, raw p under 0.05 but q is not, and lift is under 1.5
  assert.ok(hb.stats.p < 0.05 && hb.q > 0.05 && hb.stats.lift < PARAMS.lift_min);
  assert.strictEqual(hb.st.status, 'unsupported');
});

test('every status is a known one with no causal wording; supported only if the planted table clears the small-cell rule (it does not today)', () => {
  const rows = [...run(20).rows, ...run(1).rows];
  const allowed = ['supported', 'weak', 'unsupported', 'insufficient_data'];
  rows.forEach((r) => assert.ok(allowed.includes(r.st.status)));
  assert.ok(!/caus/i.test(JSON.stringify(rows.map((r) => r.st))));
  const plantedClears = Math.min(...Object.values(X.association_dm2_hba1c.table)) >= MIN_CELL;
  assert.strictEqual(run(20).rows.filter((r) => r.st.status === 'supported').length, plantedClears ? 1 : 0);
});

test('order pair obesity and HTN (12 with both, 4 and 4 alone): a small-cell pair, so insufficient_data and no statistics', () => {
  const { rows } = run(1);
  const r = find(rows, code('obesity'), code('htn'));
  assert.deepStrictEqual([r.counts.both, r.counts.a_only + r.counts.b_only], [X.order_obesity_before_htn.both, 8]);
  assert.deepStrictEqual([r.rule.ok, r.stats, r.q, r.st.status], [false, null, null, 'insufficient_data']);
});

test('CKD (8 patients) and the anomaly pair (fever and hypothermia, only pp05) are small-cell pairs: no statistics, table masked', () => {
  const { rows } = run(1);
  const an = find(rows, ...X.patient_anomaly.codes);
  assert.deepStrictEqual([an.counts.both, an.counts.a_only, an.counts.b_only], [1, 0, 0]);
  assert.deepStrictEqual([an.rule.ok, an.stats, an.st.status, an.rule.n], [false, null, 'insufficient_data', null]);
  const ckd = rows.filter((r) => [r.pair.a.code, r.pair.b.code].includes(code('ckd')));
  assert.ok(ckd.length >= 8);
  ckd.forEach((r) => assert.strictEqual(r.st.status, 'insufficient_data'));
});

test('with every element allowed, a pair with a hidden cell never gets p, q or a status other than insufficient_data', () => {
  const { rows, adj } = run(1);
  rows.filter((r) => !r.rule.ok).forEach((r) => { assert.deepStrictEqual([r.stats, r.q, r.st.status], [null, null, 'insufficient_data']); assert.ok(Object.values(r.rule.table).some((v) => v === '<5' || r.rule.reasons.includes('too_few_exposed'))); });
  assert.strictEqual(adj.tests, rows.filter((r) => r.rule.ok).length);
  assert.strictEqual(adj.untested.length, rows.length - adj.tests);
});

test('the same input gives the same run twice (order and numbers are stable)', () => {
  assert.deepStrictEqual(JSON.stringify(run(20).rows), JSON.stringify(run(20).rows));
});
