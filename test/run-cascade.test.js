// Row O4b tests: runCascade (the mining step of the cascade kind). No database: an injected source gives the sequences.
// Run: node --test test/run-cascade.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { readRunParams, runCascade } = require('../run');

const P = (over) => readRunParams(['cascade'], { cascade: { min_patients: 5, ...over } }).params.cascade;
const D = (n) => `2020-01-${String(n).padStart(2, '0')}`;
const St = (day, ...elements) => ({ elements, t: D(day), t_precision: 'day' });
const rep = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const OB = 'S|obesity', HT = 'S|htn', CK = 'S|ckd', RA = 'S|rash', FL = 'S|flu';
const planted = () => [
  ...rep(20, () => [St(1, OB), St(5, HT), St(9, CK)]),
  ...rep(10, () => [St(1, OB), St(5, HT)]),
  ...rep(3, () => [St(1, RA), St(5, OB)]),                    // 3 patients: under the minimum, never a pattern
  ...rep(8, () => [St(3, FL)]),                                // frequent alone, chained to nothing
];
const src = (sequences, extra) => ({ sequences: async (o) => { src.last = o; return { ok: true, status: null, stopped: false, reasons: [], n: sequences.length, sequences, n_sequences: sequences.length, ...extra }; } });
const find = (r, pt) => r.items.find((i) => i.pattern.join('>') === pt);

test('planted: obesity, then HTN, then CKD is the one cascade; noise and the lone flu are not chained', async () => {
  const r = await runCascade(src(planted()), P());
  assert.deepStrictEqual(r.items.map((i) => i.pattern), [[OB, HT, CK]]);
  assert.deepStrictEqual([r.kind, r.tests, r.untested, r.items[0].patients, r.items[0].status, r.items[0].rule.ok], ['cascade', 1, 0, 20, null, true]);
  assert.ok(r.tree.nodes.some((n) => n.pattern.join('>') === `${OB}>${HT}` && n.patients === 30));
  assert.ok(!r.tree.nodes.some((n) => n.pattern.includes(RA)));
  assert.ok(!r.tree.nodes.some((n) => n.pattern.includes(FL) && n.length > 1));
  assert.deepStrictEqual([r.candidates.truncated, r.candidates.cascades, r.candidates.patterns], [false, 1, r.tree.nodes.length]);
});

test('the source gets the options of the run, and the parameters are the stored ones', async () => {
  const s = src(planted()), cancel = () => false, prog = () => {};
  await runCascade(s, P(), { isCancelled: cancel, onProgress: prog, scope: { mode: 'all' } });
  assert.deepStrictEqual([src.last.isCancelled === cancel, src.last.onProgress === prog, src.last.scope, src.last.params.max_length], [true, true, { mode: 'all' }, 4]);
});

test('the gap rules of the run reach prefixSpan', async () => {
  const seqs = rep(8, () => [St(1, OB), St(25, HT)]);
  assert.strictEqual((await runCascade(src(seqs), P())).items.length, 1);
  assert.strictEqual((await runCascade(src(seqs), P({ max_gap_days: 10 }))).items.length, 0);   // 24 days apart
  assert.strictEqual((await runCascade(src(seqs), P({ min_gap_days: 30 }))).items.length, 0);
  assert.strictEqual((await runCascade(src(seqs), P({ min_gap_days: 20, max_gap_days: 30 }))).items.length, 1);
});

test('cell rule (PD-10): a cascade under min_cell is insufficient_data and is not one of the tests', async () => {
  const seqs = [...rep(9, () => [St(1, OB), St(5, HT)]), ...rep(6, () => [St(1, HT), St(5, CK)])];
  const r = await runCascade(src(seqs), P({ min_cell: 8 }));
  assert.deepStrictEqual([r.items.length, r.tests, r.untested], [2, 1, 1]);
  assert.deepStrictEqual([find(r, `${OB}>${HT}`).status, find(r, `${OB}>${HT}`).rule.ok], [null, true]);
  assert.deepStrictEqual([find(r, `${HT}>${CK}`).status, find(r, `${HT}>${CK}`).rule.ok, find(r, `${HT}>${CK}`).reasons.length], ['insufficient_data', false, 1]);
});

test('masked by default: no exact count field, no sequences, no patient id or step time; mask false (owner) adds the exact count', async () => {
  const seqs = planted().map((sq, i) => sq.map((st) => ({ ...st, patient: `p${i}` })));   // an id on a step must never travel
  const r = await runCascade(src(seqs), P());
  const text = JSON.stringify(r);
  assert.ok(!('sequences' in r) && !text.includes('"p1"') && !text.includes('2020-01') && !('counts' in r.items[0]));
  assert.ok(r.tree.nodes.every((n) => !('counts' in n) && typeof n.patients === 'number'));
  const owner = await runCascade(src(planted()), P(), { mask: false });
  assert.deepStrictEqual(owner.items[0].counts, { patients: 20 });
});

test('max_patterns caps the tree and says so', async () => {
  const r = await runCascade(src(planted()), P({ max_patterns: 3 }));
  assert.strictEqual(r.candidates.truncated, true);
  assert.strictEqual(r.tree.nodes.length, 3);
  assert.ok(r.tree.nodes.every((n) => n.parent === null || r.tree.nodes.some((o) => o.id === n.parent)));
});

test('not ok from the source (too few patients): no items, insufficient_data, nothing tested', async () => {
  const r = await runCascade({ sequences: async () => ({ ok: false, status: 'insufficient_data', reasons: ['too few patients'], sequences: [] }) }, P());
  assert.deepStrictEqual([r.items, r.tests, r.status, r.reasons, r.tree], [[], 0, 'insufficient_data', ['too few patients'], null]);
});

test('cancel: before, from the source (stopped), or after the source gives code cancelled and nothing', async () => {
  await assert.rejects(runCascade(src(planted()), P(), { isCancelled: () => true }), { code: 'cancelled' });
  await assert.rejects(runCascade({ sequences: async () => ({ ok: false, stopped: true, status: 'stopped' }) }, P()), { code: 'cancelled' });
  let calls = 0;
  await assert.rejects(runCascade(src(planted()), P(), { isCancelled: () => ++calls > 1 }), { code: 'cancelled' });
});

test('bad input is refused', async () => {
  await assert.rejects(runCascade({}, P()), /sequences\(options\)/);
  await assert.rejects(runCascade(src([]), 'x'), /cascade block/);
  await assert.rejects(runCascade({ sequences: async () => 'x' }, P()), /buildSequences/);
});
