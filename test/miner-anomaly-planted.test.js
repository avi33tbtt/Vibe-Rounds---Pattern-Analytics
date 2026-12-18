// Row C9e tests: the anomaly miner (pairExpected, rankUnexpected, rareCombinations, applyAnomalyCellRule) on the planted fixture, against expected.json and hand-checked numbers.
// Counts are built in memory from the bundle: no database. Run: node --test test/miner-anomaly-planted.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const M = require('../miner-assoc');
const Z = require('../miner-anomaly');

const DIR = path.join(__dirname, 'fixtures', 'planted');
const bundle = JSON.parse(fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'));
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const res = bundle.entry.map((e) => e.resource).filter((r) => r.resourceType !== 'Patient');
const els = new Map();
for (const r of res) {
  const c = r.code.coding[0], k = `${c.system}|${c.code}`;
  if (!els.has(k)) els.set(k, { system: c.system, code: c.code, set: new Set() });
  els.get(k).set.add(r.subject.reference.replace('Patient/', ''));
}
const dictionary = [...els.values()].map((e) => ({ resource: 'Any', system: e.system, code: e.code, display: '', count: e.set.size, patients: e.set.size }));
const setOf = (e) => els.get(`${e.system}|${e.code}`).set;
const countsOfPair = (p) => {
  const A = setOf(p.a), B = setOf(p.b), both = [...A].filter((x) => B.has(x)).length;
  return { n: X.patients, both, a_only: A.size - both, b_only: B.size - both, neither: X.patients - A.size - B.size + both };
};
// 15 exposed so that obesity and HTN (16 patients each) are common elements too: 6 elements, 15 pairs.
const PARAMS = { min_exposed: 15, min_cell: 5 };
const RANK = { min_residual: 1, q_max: 0.2, max_items: 10 }, RARE = { min_exposed: 15, rare_ratio: 0.25, min_expected: 5, max_items: 10 };
const cand = M.candidates(dictionary, { mode: 'all' }, PARAMS).candidates;
const items = cand.map((pair) => { const counts = countsOfPair(pair); return { pair, counts, rule: M.applyCellRule(counts, PARAMS) }; });
const code = (k) => X.codes[k].code, LOINC = X.association_dm2_hba1c.loinc;
const has = (it, x, y) => [it.pair.a.code, it.pair.b.code].sort().join() === [x, y].sort().join();
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} is not ${y}`);

test('the planted DM2 with HbA1c pair has cells 16/4/4/16 (expected.json): expected 10 and residual 6 over sqrt(10) by hand, more often than expected', () => {
  const t = X.association_dm2_hba1c.table, it = items.find((i) => has(i, code('dm2'), LOINC));
  assert.deepStrictEqual(it.counts, { n: 40, both: t.a_and_b, a_only: t.a_only, b_only: t.b_only, neither: t.neither });
  const e = Z.pairExpected({ ok: true, cells: { a: 16, b: 4, c: 4, d: 16 } });   // hand-built: the math only, the rule is not bypassed anywhere else
  near(e.expected, 10); near(e.residual, 6 / Math.sqrt(10)); assert.deepStrictEqual([e.direction, e.low_expected], ['more', false]);
});

test('the small-cell rule (PD-10) is not weakened to make the plant show: DM2 with HbA1c has two cells of 4, so it is untested, never listed, and its masked view hides them', () => {
  const r = Z.rankUnexpected(items, RANK), it = items.find((i) => has(i, code('dm2'), LOINC));
  assert.deepStrictEqual(it.rule.reasons, ['small_cell']);
  assert.ok(!r.items.some((i) => has(i, code('dm2'), LOINC)));
  assert.ok(r.untested.some((u) => [u.pair.a.code, u.pair.b.code].includes(LOINC) && [u.pair.a.code, u.pair.b.code].includes(code('dm2'))));
  assert.strictEqual(r.untested.length, 6);
  assert.deepStrictEqual(r.tests, 9);
  assert.throws(() => Z.pairExpected(it.rule), /small-cell/);
});

test('unexpected list: only HbA1c with rhinitis and HbA1c with sprain (14/6/6/14, expected 10, residual 4 over sqrt(10), p about 0.0256, q about 0.1154); the no-effect rhinitis and sprain control is not listed', () => {
  const r = Z.rankUnexpected(items, RANK);
  assert.deepStrictEqual(r.items.map((i) => i.cells), [{ a: 14, b: 6, c: 6, d: 14 }, { a: 14, b: 6, c: 6, d: 14 }]);
  assert.ok(r.items.every((i) => [code('rhinitis'), code('sprain')].some((c) => has(i, LOINC, c)) && i.direction === 'more' && !i.low_expected));
  for (const i of r.items) { near(i.expected, 10); near(i.residual, 4 / Math.sqrt(10)); assert.ok(Math.abs(i.p - 0.0256) < 5e-4 && Math.abs(i.q - 0.1154) < 5e-4); }
  assert.ok(!r.items.some((i) => has(i, code('rhinitis'), code('sprain'))));
  const control = items.find((i) => has(i, code('rhinitis'), code('sprain')));
  assert.strictEqual(X.no_effect_rhinitis_sprain.must_not_be_supported, true);
  assert.deepStrictEqual([Z.pairExpected(control.rule).residual, Z.pairExpected(control.rule).direction], [0, 'as_expected']);
});

test('a tighter q_max empties the list, and the cap truncates it (2 listed, cap 1)', () => {
  assert.strictEqual(Z.rankUnexpected(items, { ...RANK, q_max: 0.05 }).items.length, 0);
  const c = Z.rankUnexpected(items, { ...RANK, max_items: 1 });
  assert.deepStrictEqual([c.items.length, c.kept, c.truncated], [1, 2, true]);
});

test('rare list: DM2 never with obesity or HTN, HbA1c never with HTN (each expected 8, gap 8), flagged never_together; the cap keeps the first by key', () => {
  const r = Z.rareCombinations(items.map(({ pair, counts }) => ({ pair, counts })), RARE);
  assert.strictEqual(r.listed, 3);
  assert.ok(r.items.every((i) => i.never_together && i.observed === 0 && i.expected === 8 && i.gap === 8));
  const pairs = r.items.map((i) => [i.pair.a.code, i.pair.b.code].sort().join());
  assert.deepStrictEqual(pairs.sort(), [[code('dm2'), code('htn')], [code('dm2'), code('obesity')], [LOINC, code('htn')]].map((p) => p.sort().join()).sort());
  const cap = Z.rareCombinations(items.map(({ pair, counts }) => ({ pair, counts })), { ...RARE, max_items: 2 });
  assert.deepStrictEqual([cap.items.length, cap.listed, cap.truncated], [2, 3, true]);
  assert.deepStrictEqual(cap.items.map((i) => i.key), r.items.slice(0, 2).map((i) => i.key));
});

test('masked view: a rare never-together item stays listed with <5 and no total, expected or never_together; the owner view shows 0 and 8', () => {
  const it = Z.rareCombinations(items.map(({ pair, counts }) => ({ pair, counts })), RARE).items[0];
  const m = Z.applyAnomalyCellRule(it, PARAMS);
  assert.deepStrictEqual([m.table.a, m.table.d], ['<5', '<5']);   // the neither cell is 4 as well
  assert.deepStrictEqual([m.hidden, m.n, m.expected, m.gap, m.never_together, m.key], [['a', 'd'], null, null, null, null, it.key]);
  const o = Z.applyAnomalyCellRule(it, PARAMS, { mask: false });
  assert.deepStrictEqual([o.table.a, o.expected, o.never_together], [0, 8, true]);
});

test('masked view of the two unexpected items shows every cell (all at least 5) with their numbers', () => {
  for (const it of Z.rankUnexpected(items, RANK).items) {
    const m = Z.applyAnomalyCellRule(it, PARAMS);
    assert.deepStrictEqual([m.table, m.hidden, m.n, m.expected], [{ a: 14, b: 6, c: 6, d: 14 }, [], 40, 10]);
  }
});
