// Row G1a tests: revalidate.js classify (pure, no database). Run: node --test test/revalidate.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { CLASSES, classify, strengthOf, directionOf } = require('../revalidate');

const A = (status, lift, more = {}) => ({ stat_status: status, stats: { counts: { both: 20, a_only: '<5', b_only: 30 }, effect: { lift, ...more.effect }, q: more.q === undefined ? 0.01 : more.q, ...more.stats } });
const S = (status, share, more = {}) => ({ stat_status: status, stats: { counts: { a_then_b: 40, b_then_a: 10 }, effect: { direction_share: share }, q: 0.01, ...more } });
const cls = (a, b, o) => classify(a, b, o).classification;

test('planted association numbers give all five classes', () => {
  assert.strictEqual(cls(A('supported', 3), A('supported', 3.2)), 'remains_supported');       // 6 percent change in |ln lift|
  assert.strictEqual(cls(A('supported', 3), A('supported', 6)), 'stronger_or_new_evidence');  // ln 6 / ln 3 = 1.63
  assert.strictEqual(cls(A('supported', 3), A('supported', 1.6)), 'weaker');                  // ln 1.6 / ln 3 = 0.43
  assert.strictEqual(cls(A('supported', 3), A('weak', 2)), 'weaker');
  assert.strictEqual(cls(A('supported', 3), A('unsupported', 1.05)), 'unsupported');
  assert.strictEqual(cls(A('supported', 3), A('insufficient_data', undefined)), 'insufficient_data');
  assert.deepStrictEqual([...CLASSES].sort(), ['insufficient_data', 'remains_supported', 'stronger_or_new_evidence', 'unsupported', 'weaker']);
});
test('sequence evidence is compared by direction share', () => {
  assert.strictEqual(cls(S('supported', 0.8), S('supported', 0.82)), 'remains_supported');
  assert.strictEqual(cls(S('supported', 0.7), S('supported', 0.95)), 'stronger_or_new_evidence');
  assert.strictEqual(cls(S('supported', 0.9), S('supported', 0.65)), 'weaker');
  assert.strictEqual(cls(S('supported', 0.8), S('supported', 0.2)), 'unsupported');            // the order flipped
  assert.strictEqual(classify(S('supported', 0.8), S('supported', 0.2)).reasons[0], 'direction_changed');
});
test('a flipped association direction is unsupported even when both runs are supported', () => {
  const r = classify(A('supported', 3), A('supported', 0.3));
  assert.deepStrictEqual([r.classification, r.reasons], ['unsupported', ['direction_changed']]);
});
test('an earlier run that was not supported and a supported new run is new evidence; still weak stays weaker', () => {
  for (const s of ['weak', 'unsupported', 'insufficient_data']) assert.deepStrictEqual([cls(A(s, 1.2), A('supported', 3)), classify(A(s, 1.2), A('supported', 3)).reasons], ['stronger_or_new_evidence', ['newly_supported']]);
  assert.deepStrictEqual([cls(A('weak', 2), A('weak', 2)), classify(A('weak', 2), A('weak', 2)).reasons], ['weaker', ['still_weak']]);
  assert.strictEqual(cls(A('insufficient_data', undefined), A('unsupported', 1)), 'unsupported');
});
test('hidden or missing numbers give no verdict from them', () => {
  const hidden = (x) => ({ stat_status: 'supported', stats: { counts: {}, effect: x, q: 0.01 } });
  for (const x of [{ lift: '<5' }, { lift: null }, {}, { lift: NaN }, { direction_share: '<5' }]) {
    const r = classify(A('supported', 3), hidden(x)); assert.deepStrictEqual([r.classification, r.reasons], ['insufficient_data', ['hidden_number']], JSON.stringify(x));
  }
  assert.strictEqual(cls(hidden({ lift: null }), A('supported', 3)), 'insufficient_data');
  // status-only verdicts need no number
  assert.strictEqual(cls(hidden({ lift: null }), A('unsupported', null)), 'unsupported');
  assert.strictEqual(cls({ stat_status: 'odd' }, A('supported', 3)), 'insufficient_data');
  assert.strictEqual(classify({ stat_status: 'odd' }, A('supported', 3)).reasons[0], 'previous_unreadable');
  assert.strictEqual(classify(A('supported', 3), { stat_status: 'odd' }).reasons[0], 'next_unreadable');
});
test('delta shows from and to as saved; a change only where both numbers are real; hidden stays hidden', () => {
  const d = classify(A('supported', 3), A('supported', 6, { stats: { counts: { both: 25, a_only: 7, b_only: '<5', neither: 100 } } })).delta;
  assert.deepStrictEqual(d.status, { from: 'supported', to: 'supported' });
  assert.deepStrictEqual(d.counts.both, { from: 20, to: 25, change: 5 });
  assert.deepStrictEqual(d.counts.a_only, { from: '<5', to: 7 });        // no arithmetic on a hidden number
  assert.deepStrictEqual(d.counts.b_only, { from: 30, to: '<5' });
  assert.deepStrictEqual(d.counts.neither, { from: null, to: 100 });
  assert.deepStrictEqual([d.q.from, d.q.to, d.direction], [0.01, 0.01, { from: 'positive', to: 'positive' }]);
  assert.ok(d.strength.change > 0.6 && d.strength.change < 0.7);
  assert.strictEqual(classify(A('supported', 3), A('supported', null)).delta.strength.change, undefined);
});
test('tolerance is an option; bad options and bad evidence are refused; inputs are not changed', () => {
  assert.strictEqual(cls(A('supported', 3), A('supported', 3.5), { rel_tolerance: 0.1 }), 'stronger_or_new_evidence');
  assert.strictEqual(cls(A('supported', 3), A('supported', 3.5), { rel_tolerance: 0.5 }), 'remains_supported');
  for (const o of [{ rel_tolerance: 0 }, { rel_tolerance: 1 }, { rel_tolerance: 'x' }, { other: 1 }, 5]) assert.throws(() => classify(A('supported', 3), A('supported', 3), o), (e) => e.code === 'invalid');
  for (const b of [null, [], 'x', undefined]) { assert.throws(() => classify(b, A('supported', 3)), (e) => e.code === 'invalid'); assert.throws(() => classify(A('supported', 3), b), (e) => e.code === 'invalid'); }
  const a = A('supported', 3), b = A('supported', 6), copy = JSON.stringify([a, b]); classify(a, b); assert.strictEqual(JSON.stringify([a, b]), copy);
  assert.strictEqual(cls(A('supported', 1), A('supported', 1)), 'remains_supported');          // strength 0 to 0
  assert.strictEqual(cls(A('supported', 1), A('supported', 2)), 'stronger_or_new_evidence');   // from nothing
  assert.deepStrictEqual([strengthOf({}), directionOf({})], [null, null]);
});
