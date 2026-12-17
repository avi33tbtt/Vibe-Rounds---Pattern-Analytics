// Row N2c tests: time between steps. Run: node --test test/cascade-intervals.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const I = require('../cascade-intervals');
const M = require('../cascade-match');
const D = (t) => ({ t, t_precision: 'day' });

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cascade-intervals.js'), '--selftest']).toString(), /selftest: ok/);
});

test('even and odd counts: median and quartiles by hand', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5].map((_, i) => I.quantile([5, 1, 4, 2, 3], i / 4)), [1, 2, 3, 4, 5]);
  assert.strictEqual(I.quantile([10, 20], 0.5), 15);
});

test('month and year dates are counted as not measurable, never guessed', () => {
  const s = I.summarize([[D('2020-01-01'), { t: '2020-06-01', t_precision: 'month' }], [D('2020-01-01'), { t: '2021-01-01', t_precision: 'year' }]]);
  assert.strictEqual(s.gaps[0].n_measured, 0);
  assert.strictEqual(s.gaps[0].n_not_measurable, 2);
  assert.strictEqual(s.gaps[0].median, null);
});

test('works on real matcher output (at of each step)', () => {
  const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
  const ev = (code, t) => ({ patient: 'p', resource: 'Condition', system: S, code, t, t_precision: 'day', value_num: null, unit: null, status: 'active' });
  const hyp = { scope: { require: [el('DM')] }, steps: [el('A'), el('B')], window: 365 };
  const r = M.matchPatient([ev('DM', '2019-01-01'), ev('A', '2020-01-01'), ev('B', '2020-01-31')], hyp);
  assert.strictEqual(I.stepGaps(r.steps.map((x) => x.at))[0].days, 30);
});
