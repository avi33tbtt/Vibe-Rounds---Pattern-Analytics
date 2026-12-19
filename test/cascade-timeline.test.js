// Row R3a tests: timeline model of one cascade pattern. Run: node --test test/cascade-timeline.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const T = require('../cascade-timeline');
const M = require('../cascade-match');
const S = 'http://snomed.info/sct';
const ev = (code, t) => ({ patient: 'p', resource: 'Condition', system: S, code, t, t_precision: t ? 'day' : null, value_num: null, unit: null, status: 'active' });
const hyp = { scope: { require: [{ system: S, code: 'DM' }] }, steps: [{ system: S, code: 'A' }, { system: S, code: 'B' }, { system: S, code: 'C' }], window: 3650 };
const steps = (events) => M.matchPatient([ev('DM', '2019-01-01'), ...events], hyp).steps;
const day = (d) => new Date(Date.UTC(2020, 0, 1 + d)).toISOString().slice(0, 10);

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cascade-timeline.js'), '--selftest']).toString(), /selftest: ok/);
});

test('real matcher output: reached, first occurrence, transition share and gaps', () => {
  const pts = [];
  for (let i = 0; i < 8; i++) pts.push(steps([ev('A', day(0)), ev('B', day(10 * (i + 1))), ...(i < 4 ? [ev('C', day(400))] : [])]));
  const o = T.timeline(pts, { mask: false });
  assert.deepStrictEqual(o.steps.map((s) => s.reached), [8, 8, 4]);
  assert.strictEqual(o.steps[2].transition_share, 0.5);
  assert.strictEqual(o.steps[1].transition_share, 1);
  assert.strictEqual(o.transitions[0].median, 45);
  assert.strictEqual(o.transitions[0].n_measured, 8);
  assert.strictEqual(o.transitions[1].n_measured, 4);
});

test('small cells are masked by default and shown for the owner', () => {
  const pts = [];
  for (let i = 0; i < 6; i++) pts.push(steps([ev('A', day(0)), ev('B', day(5 + i)), ...(i < 3 ? [ev('C', day(100))] : [])]));
  const m = T.timeline(pts);
  assert.strictEqual(m.steps[2].reached, '<5');
  assert.strictEqual(m.steps[2].transition_share, null);
  assert.strictEqual(m.transitions[1].n_measured, '<5');
  assert.strictEqual(m.transitions[1].median, null);
  assert.strictEqual(m.steps[1].reached, 6);
  assert.notStrictEqual(m.transitions[0].median, null);
  const o = T.timeline(pts, { mask: false });
  assert.strictEqual(o.steps[2].reached, 3);
  assert.notStrictEqual(o.transitions[1].median, null);
});

test('a masked result never carries a count under 5', () => {
  const pts = [steps([ev('A', day(0)), ev('B', day(3))]), steps([ev('A', day(0))])];
  const m = T.timeline(pts.map((p) => p.slice(0, 2)));
  const text = JSON.stringify(m);
  for (const v of [m.patients, ...m.steps.map((s) => s.reached), ...m.steps.map((s) => s.first_occurrence)]) assert.strictEqual(v, '<5');
  assert.ok(!/"(reached|first_occurrence|n_measured)":[0-4][,}]/.test(text));
});

test('month precision and missing steps are counted, not guessed', () => {
  const mo = { status: 'matched', n_events: 1, at: { t: '2020-01', t_precision: 'month' } };
  const dy = { status: 'matched', n_events: 1, at: { t: '2020-03-01', t_precision: 'day' } };
  const o = T.timeline([[mo, dy], [dy, dy], [dy, { status: 'absent', n_events: 0, at: null }]], { mask: false });
  assert.strictEqual(o.transitions[0].n_not_measurable, 1);
  assert.strictEqual(o.transitions[0].n_not_reached, 1);
  assert.strictEqual(o.transitions[0].n_measured, 1);
});

test('bad input is refused', () => {
  assert.throws(() => T.timeline('x'), /list/);
  assert.throws(() => T.timeline([[{}]]), /at least 2 steps/);
  assert.throws(() => T.timeline([[{}, {}], [{}]]), /same number/);
});
