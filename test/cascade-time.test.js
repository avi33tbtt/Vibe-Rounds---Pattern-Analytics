// Row M4 tests: cascade time rules. Run: node --test test/cascade-time.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const C = require('../cascade-time');

const D = (t, p = 'day', extra) => ({ patient: 'p', code: 'x', t, t_precision: p, ...extra });

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cascade-time.js'), '--selftest']).toString(), /selftest: ok/);
});

test('the six outcomes stay separate and PD-24 lists exactly six', () => {
  assert.strictEqual(new Set(C.OUTCOMES).size, 6);
  const seen = new Set([
    C.outcome(D('2020-03-01'), [D('2020-03-10')], 30, null),
    C.outcome(D('2020-03-01'), [D('2020-02-10')], 30, null),
    C.outcome(D('2020-03-01'), [D('2020-03-01')], 30, null),
    C.outcome(D('2020-03-01'), [], 30, D('2020-06-01')),
    C.outcome(D('2020-03-01'), [], 30, D('2020-03-05')),
    C.outcome(D('2020-03-01'), [{ t: null }], 30, null)
  ]);
  assert.deepStrictEqual([...seen].sort(), [...C.OUTCOMES].sort());
});

test('window edge: day 30 is inside a 30-day window, day 31 is not (hand-counted, 2020 leap year)', () => {
  assert.strictEqual(C.outcome(D('2020-02-01'), [D('2020-03-02')], 30, D('2020-03-02')), 'b_after_in_window');   // Feb has 29 days: 02-01 + 30 = 03-02
  assert.strictEqual(C.outcome(D('2020-02-01'), [D('2020-03-03')], 30, D('2020-03-03')), 'no_b_follow_up_ok');
});

test('episode gaps: Observation 1 day, Condition 30 days; other patients and codes never join', () => {
  assert.strictEqual(C.EPISODE_GAP.Observation, 1); assert.strictEqual(C.EPISODE_GAP.Condition, 30);
  const two = C.groupEpisodes([D('2020-01-01'), D('2020-01-02')], 1);
  assert.strictEqual(two.episodes.length, 2);
  assert.strictEqual(C.groupEpisodes([D('2020-01-01'), D('2020-01-02')], 30).episodes.length, 1);
  const g = C.groupEpisodes([D('2020-01-01'), D('2020-01-01', 'day', { code: 'y' })], 30);
  assert.strictEqual(g.episodes.length, 2);
});

test('missing data is never a negative finding: an undated B gives unknown, not "no B"', () => {
  assert.strictEqual(C.outcome(D('2020-03-01'), [{ patient: 'p', code: 'b', t: null, t_precision: null }], 90, D('2021-01-01')), 'unknown');
});

test('direction: order of A and B, never cause', () => {
  assert.deepStrictEqual(C.DIRECTIONS.length, 5);
  assert.strictEqual(C.direction([D('2020-01-01')], [D('2020-01-02')]), 'a_first');
  assert.strictEqual(C.direction([D('2020-01-02')], [D('2020-01-01')]), 'b_first');
  assert.strictEqual(C.direction([D('2020-01-01')], [D('2020-01-01T09:00:00Z', 'instant')]), 'same_time');
});
