// Row C11e tests: runSequence on the planted fixture (order counts built in memory from the bundle through classifyOrder: no database).
// Run: node --test test/run-sequence.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runSequence, readRunParams } = require('../run');
const { classifyOrder, tallyOrder } = require('../miner-seq');

const DIR = path.join(__dirname, 'fixtures', 'planted');
const bundle = JSON.parse(fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'));
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const res = bundle.entry.map((e) => e.resource).filter((r) => r.resourceType !== 'Patient');
const els = new Map();   // element -> patient -> first dated row
for (const r of res) {
  const c = r.code.coding[0], k = `${c.system}|${c.code}`, t = r.onsetDateTime || r.effectiveDateTime, p = r.subject.reference.replace('Patient/', '');
  if (!els.has(k)) els.set(k, { system: c.system, code: c.code, by: new Map() });
  const m = els.get(k).by, old = m.get(p);
  if (!old || (t && t < old)) m.set(p, t);
}
const dictionary = [...els.values()].map((e) => ({ resource: 'Any', system: e.system, code: e.code, display: '', count: e.by.size, patients: e.by.size }));
const firstOf = (e, p) => ({ t: els.get(`${e.system}|${e.code}`).by.get(p), kind: 'onset', precision: 'day' });
const source = {
  dictionary: async () => dictionary,
  seqCounts: async (pair, params) => {
    const A = els.get(`${pair.a.system}|${pair.a.code}`).by, B = els.get(`${pair.b.system}|${pair.b.code}`).by;
    const both = [...A.keys()].filter((p) => B.has(p));
    const t = tallyOrder(both.map((p) => classifyOrder(firstOf(pair.a, p), firstOf(pair.b, p), params)));
    return { n: X.patients, both_present: both.length, a_then_b: t.a_then_b, b_then_a: t.b_then_a, same_day: t.same_day, neither: t.neither, no_time: t.no_time, kind_mismatch: t.kind_mismatch, too_coarse: t.too_coarse };
  }
};
const seq = (over) => readRunParams(['sequence'], { sequence: { window_days: 3650, min_exposed: 10, ...over } }).params.sequence;
const code = (k) => X.codes[k].code;
const find = (items, x, y) => items.find((r) => [r.pair.a.code, r.pair.b.code].sort().join() === [x, y].sort().join());

test('planted order, obesity then HTN (12 patients, every obesity first): a_first, all 12 ordered, the direction class beside it is 0', async () => {
  const r = await runSequence(source, seq({}), { mask: false });
  const it = find(r.items, code('obesity'), code('htn'));
  const obesityIsA = it.pair.a.code === code('obesity'), o = X.order_obesity_before_htn;
  assert.deepStrictEqual([it.counts.both_present, obesityIsA ? it.counts.a_then_b : it.counts.b_then_a, obesityIsA ? it.counts.b_then_a : it.counts.a_then_b, it.counts.same_day], [o.both, o.obesity_first, o.htn_first, o.same_time]);
  assert.deepStrictEqual([it.stats.direction_share, it.stats.p < 0.001, it.stats.direction], [obesityIsA ? 1 : 0, true, obesityIsA ? 'a_first' : 'b_first']);
  assert.strictEqual(it.status, 'supported');
});

test('masked by default: the classes under 5 show <5, no total, and direction_share, ratio, p and q are left out; no raw counts', async () => {
  const r = await runSequence(source, seq({}));
  const it = find(r.items, code('obesity'), code('htn'));
  assert.deepStrictEqual([it.rule.table.same_day, it.rule.both_present, it.rule.ordered, it.stats.direction_share, it.stats.ratio, it.stats.p, it.q, it.counts], ['<5', null, null, null, null, null, null, undefined]);
  assert.strictEqual(it.status, 'supported');   // the status itself is a word, not a count
});

test('at the demo min_exposed of 20 the 12-patient pair is insufficient_data: too_few_usable, no statistics, not counted in the tests', async () => {
  const r = await runSequence(source, seq({ min_exposed: 20 }));
  const it = find(r.items, code('obesity'), code('htn'));
  assert.ok(!it || (it.status === 'insufficient_data' && it.stats === null && it.q === null));
  assert.strictEqual(r.items.filter((i) => i.stats).length, r.tests);
});

test('the window decides: a 100 day window finds no order for obesity and HTN (a year apart), so the pair is small-cell and untested', async () => {
  const r = await runSequence(source, seq({ window_days: 100 }));
  const it = find(r.items, code('obesity'), code('htn'));
  assert.deepStrictEqual([it.status, it.stats, it.rule.reasons.includes('small_key_cell')], ['insufficient_data', null, true]);
  assert.ok(r.untested.length >= 1);
});

test('q is BH over the tested pairs only; statuses are known words with no causal wording; progress and cancel work; bad input is refused', async () => {
  const r = await runSequence(source, seq({ min_exposed: 1 }), { mask: false });
  r.items.filter((i) => i.stats).forEach((i) => assert.ok(i.q >= i.stats.p && i.q <= 1));
  r.items.forEach((i) => assert.ok(['supported', 'weak', 'unsupported', 'insufficient_data'].includes(i.status)));
  assert.ok(!/caus/i.test(JSON.stringify(r.items.map((i) => [i.status, i.reasons]))));
  const seen = [];
  await runSequence(source, seq({}), { onProgress: (d, t) => seen.push([d, t]) });
  assert.ok(seen.length > 0 && seen[seen.length - 1][0] === seen[seen.length - 1][1]);
  let n = 0;
  await assert.rejects(runSequence(source, seq({}), { isCancelled: () => ++n > 0 }), (e) => e.code === 'cancelled');
  await assert.rejects(runSequence({ dictionary: async () => [] }, seq({})), /source needs/);
  await assert.rejects(runSequence(source, null), /sequence block/);
});
