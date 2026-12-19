// Row O2a tests: episodeSequence (miner-cascade.js), pure. Run: node --test test/miner-cascade.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { episodeSequence } = require('../miner-cascade');

const E = (element, t, resource = 'Observation', t_precision = 'day') => ({ element, resource, t, t_precision: t === null ? null : t_precision });
const names = (r) => r.steps.map((s) => s.elements);

test('events are ordered by time into steps, whatever the input order', () => {
  const r = episodeSequence([E('c', '2020-03-09'), E('a', '2020-03-01'), E('b', '2020-03-05')]);
  assert.deepStrictEqual(names(r), [['a'], ['b'], ['c']]);
  assert.deepStrictEqual(r.steps.map((s) => s.t), ['2020-03-01', '2020-03-05', '2020-03-09']);
});

test('same time shares ONE step, a sorted set: same time is not before', () => {
  const r = episodeSequence([E('z', '2020-03-01'), E('a', '2020-03-01'), E('m', '2020-03-02')]);
  assert.deepStrictEqual(names(r), [['a', 'z'], ['m']]);
  assert.deepStrictEqual([r.steps[0].n_episodes, r.steps[1].n_episodes], [2, 1]);
});

test('instants on one day with different times are before and after, the same instant shares a step', () => {
  const I = (e, t) => E(e, t, 'Observation', 'instant');
  const r = episodeSequence([I('b', '2020-03-01T12:00:00Z'), I('a', '2020-03-01T10:00:00Z'), I('c', '2020-03-01T12:00:00Z')]);
  assert.deepStrictEqual(names(r), [['a'], ['b', 'c']]);
});

test('ten readings in a day are one episode; readings and episodes are counted apart', () => {
  const ten = Array.from({ length: 10 }, () => E('bp', '2020-03-01'));
  const r = episodeSequence([...ten, E('bp', '2020-03-05')]);   // gap 1 day (Observation): two episodes
  assert.deepStrictEqual(names(r), [['bp'], ['bp']]);
  assert.deepStrictEqual([r.steps[0].n_events, r.steps[1].n_events, r.n_events, r.n_episodes], [10, 1, 11, 2]);
});

test('episode gap: Condition 30 days by default, Observation 1, and the run can override', () => {
  const dx = [E('dm', '2020-03-01', 'Condition'), E('dm', '2020-03-20', 'Condition')];
  assert.strictEqual(episodeSequence(dx).steps.length, 1);   // 19 days apart, gap 30: one episode
  assert.strictEqual(episodeSequence(dx, { episode_gap: { Condition: 10 } }).steps.length, 2);
  const obs = [E('hb', '2020-03-01'), E('hb', '2020-03-03')];
  assert.strictEqual(episodeSequence(obs).steps.length, 2);
  assert.strictEqual(episodeSequence(obs, { default_gap: 5, episode_gap: { Observation: 5 } }).steps.length, 1);
});

test('undated and coarse events are counted, never dropped silently, and the parts add up', () => {
  const r = episodeSequence([E('a', '2020-03-01'), E('u', null), E('u', null), E('m', '2020-03', 'Observation', 'month'), E('y', '2019', 'Condition', 'year')]);
  assert.deepStrictEqual(names(r), [['a']]);
  assert.deepStrictEqual([r.undated_events, r.coarse_episodes, r.coarse_events, r.n_events], [2, 2, 2, 5]);
  assert.strictEqual(r.steps.reduce((s, x) => s + x.n_events, 0) + r.undated_events + r.coarse_events, r.n_events);
});

test('the stated precision wins over the text, and a missing one is read from the text', () => {
  const r = episodeSequence([{ element: 'a', resource: 'Observation', t: '2020-03-01', t_precision: null }, { element: 'b', resource: 'Observation', t: '2020-03', t_precision: null }]);
  assert.deepStrictEqual([names(r), r.coarse_episodes, r.steps[0].t_precision], [[['a']], 1, 'day']);
});

test('no events, no steps; no patient id is in the result', () => {
  const r = episodeSequence([]);
  assert.deepStrictEqual([r.steps, r.n_events, r.n_episodes], [[], 0, 0]);
  assert.ok(!JSON.stringify(episodeSequence([{ element: 'a', t: '2020-03-01', t_precision: 'day', patient: 'p99' }])).includes('p99'));
});

test('bad input is refused, not guessed', () => {
  assert.throws(() => episodeSequence('x'), /list/);
  assert.throws(() => episodeSequence([{ element: '' }]), /element/);
  assert.throws(() => episodeSequence([E('a', 5)]), /date text/);
  assert.throws(() => episodeSequence([null]), /object/);
  assert.throws(() => episodeSequence([], { episode_gap: { Condition: 0 } }), /episode_gap/);
  assert.throws(() => episodeSequence([], { default_gap: 1.5 }), /default_gap/);
  assert.throws(() => episodeSequence([], { episode_gap: 3 }), /episode_gap/);
});
