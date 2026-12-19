// Row Q2 tests: patient anomalies (rare combination held by one patient, rapid lab change) kept apart from population results (PD-26). In memory only.
// Run: node --test test/miner-patient.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../miner-patient');
const A = require('../miner-anomaly');

const el = (code) => ({ system: 's', code });
const rare = (x, y) => ({ pair: { a: el(x), b: el(y) } });
const PTS = [{ id: 'p1', elements: ['s|A', 's|B', 's|C'] }, { id: 'p2', elements: ['s|A'] }, { id: 'p3', elements: ['s|A', 's|B'] }, { id: 'p4', elements: ['s|C', 's|D'] }];
const reading = (t, value, unit = 'mg/dL') => ({ t, value, unit });
const two = (id, a, b, gap = 2) => ({ id, readings: [reading('2020-01-01', a), reading(`2020-01-0${1 + gap}`, b)] });
const LAB = { unit: 'mg/dL', min_gap_days: 1, max_gap_days: 7, z_min: 3.5, min_n: 5, max_items: 3 };
const crowd = [two('a', 1, 2), two('b', 1, 2.1), two('c', 1, 1.9), two('d', 1, 2), two('e', 1, 2.2), two('g', 1, 1.8), two('f', 1, 40)];

test('rare combination: a patient holding both elements of a rare pair is flagged; most pairs first, then id; the result is a patient lead, never a population finding', () => {
  const r = P.patientRareCombinations(PTS, [rare('A', 'B'), rare('A', 'C'), rare('C', 'D')], { max_items: 10 }, { mask: false });
  assert.deepStrictEqual(r.items.map((i) => [i.id, i.pairs.length]), [['p1', 2], ['p3', 1], ['p4', 1]]);
  assert.deepStrictEqual([r.scope, r.population_finding, r.result, r.kind, r.pairs_checked, r.flagged, r.examined], ['patient', false, 'needs_investigation', 'rare_combination', 3, 3, 4]);
  for (const k of ['p', 'q', 'lift', 'status', 'supported', 'odds_ratio']) assert.ok(!(k in r) && !('items' in r && r.items.some((i) => k in i)), k);
  assert.strictEqual(P.patientRareCombinations(PTS, [rare('A', 'B')], { max_items: 1 }, { mask: false }).items.length, 1);
  assert.strictEqual(P.patientRareCombinations(PTS, [rare('A', 'B'), rare('A', 'C')], { max_items: 1 }, { mask: false }).truncated, true);
});

test('rare combination, masked (default): no id, no pair, flagged count under 5 shows <5, examined left out', () => {
  const m = P.patientRareCombinations(PTS, [rare('A', 'B')], { max_items: 10 });
  assert.deepStrictEqual([m.masked, m.items, m.flagged, m.examined, m.truncated], [true, null, '<5', null, null]);
});

test('rapid change: the patient whose change per day is far from the others is flagged; rates in unit per day; masked view keeps only counts', () => {
  const r = P.rapidLabChange(crowd, LAB, { mask: false });
  assert.deepStrictEqual(r.items.map((i) => i.id), ['f']); assert.strictEqual(r.items[0].value, 19.5);   // (40 - 1) over 2 days
  assert.deepStrictEqual([r.kind, r.unit, r.status, r.scope, r.population_finding, r.result], ['rapid_change', 'mg/dL/day', 'ok', 'patient', false, 'needs_investigation']);
  const m = P.rapidLabChange(crowd, LAB);
  assert.deepStrictEqual([m.items, m.median, m.mad, m.truncated, m.flagged, m.counts.no_pair], [null, null, null, null, '<5', '<5']);
});

test('rapid change: only readings in the unit and with a gap in range count; others are counted, never converted', () => {
  const odd = { id: 'o', readings: [reading('2020-01-01', 1), reading('2020-01-02', 900, 'mmol/L'), reading('bad', 5), reading('2020-03-01', 99)] };   // 60 days apart: out of range
  const r = P.rapidLabChange([...crowd, odd, { id: 'z', readings: [] }], LAB, { mask: false });
  assert.deepStrictEqual([r.counts.no_pair, r.counts.unit_skipped, r.counts.bad_date, r.counts.examined], [2, 1, 1, 9]);
  assert.deepStrictEqual(r.items.map((i) => i.id), ['f']);
  // the same change over 6 days is a slower rate (6.5 a day) but still far from the others (about 0.5)
  assert.deepStrictEqual(P.rapidLabChange([...crowd.slice(0, 6), two('f', 1, 40, 6)], { ...LAB, min_gap_days: 1 }, { mask: false }).items.map((i) => i.id), ['f']);
  assert.strictEqual(P.rapidLabChange(crowd.slice(0, 3), LAB, { mask: false }).status, 'insufficient_data');
});

test('PD-26: patient results carry no population fields and are refused by the population ranking', () => {
  const r = P.rapidLabChange(crowd, LAB, { mask: false });
  assert.throws(() => A.rankUnexpected([r], { min_residual: 1, q_max: 0.05, max_items: 3 }), /rule/);
  assert.ok(!('q' in r.items[0]) && !('p' in r.items[0]));
});

test('bad input is refused; the input is not changed', () => {
  const before = JSON.stringify(crowd);
  P.rapidLabChange(crowd, LAB, { mask: false }); assert.strictEqual(JSON.stringify(crowd), before);
  assert.throws(() => P.patientRareCombinations(PTS, [rare('A', 'B')], { max_items: 0 }), /max_items/);
  assert.throws(() => P.patientRareCombinations([...PTS, PTS[0]], [], { max_items: 1 }), /twice/);
  assert.throws(() => P.patientRareCombinations([{ id: 'x' }], [], { max_items: 1 }), /elements/);
  assert.throws(() => P.rapidLabChange(crowd, { ...LAB, min_gap_days: 0 }), /min_gap_days/);
  assert.throws(() => P.rapidLabChange(crowd, { ...LAB, max_gap_days: 0.5 }), /max_gap_days/);
  assert.throws(() => P.rapidLabChange([{ id: 'x', readings: [{ t: '2020-01-01', value: 'a', unit: 'mg/dL' }] }], LAB), /finite/);
});
