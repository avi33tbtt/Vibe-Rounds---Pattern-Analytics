// Row N8 tests: answer states. Run: node --test test/cascade-state.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { STATES, answerState } = require('../cascade-state');

const n = (a, b, c, d, more) => ({ a, b, c, d, not_followed_up: 0, unusable_dates: 0, eligible: a + b + c + d, ...more });
const TABLE = [
  ['planted association', n(24, 6, 6, 46), 'found'],
  ['large and equal shares', n(200, 800, 200, 800), 'not_found'],
  ['modest size, equal shares', n(8, 22, 14, 38), 'inconclusive'],
  ['opposite direction', n(6, 44, 30, 20), 'inconclusive'],
  ['few exposed', n(10, 5, 6, 46), 'insufficient_data'],
  ['key cell under 5', n(4, 30, 6, 46), 'insufficient_data'],
  ['few unexposed', n(24, 6, 2, 8), 'insufficient_data'],
  ['nobody', n(0, 0, 0, 0), 'insufficient_data'],
  ['much short follow-up', n(24, 6, 6, 46, { not_followed_up: 20 }), 'insufficient_follow_up'],
  ['short follow-up is why exposed is small', n(10, 6, 6, 46, { not_followed_up: 5 }), 'insufficient_follow_up'],
  ['many unusable dates', n(24, 6, 6, 46, { unusable_dates: 60 }), 'unusable_dates'],
  ['no record of step 3 without step 1', n(24, 6, 0, 52), 'found']
];

test('each case gets its state and a reason without counts', () => {
  for (const [name, counts, want] of TABLE) {
    const got = answerState(counts);
    assert.strictEqual(got.state, want, name);
    assert.ok(got.reason.length > 0 && !/\d{2,}/.test(got.reason), name);
  }
  assert.deepStrictEqual([...new Set(TABLE.map((r) => r[2]))].sort(), [...STATES].sort(), 'all six states are covered');
});

test('thresholds are run parameters', () => {
  assert.strictEqual(answerState(n(10, 5, 6, 46), { min_exposed: 10 }).state, 'found');
  assert.strictEqual(answerState(n(24, 6, 6, 46), { min_exposed: 50 }).thresholds.min_exposed, 50);
});
