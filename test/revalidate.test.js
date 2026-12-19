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

// ---- Row G1b: recompute (association and sequence) on a fake database ----
const { recompute } = require('../revalidate');
const SY = 'http://snomed.info/sct', E = (c) => ({ system: SY, code: c });
const fakeDb = (rows) => { const calls = []; return { calls, query: async (text, values) => { calls.push({ text, values }); return { rows: [text.includes('both_present') ? rows.seq : rows.assoc] }; } }; };
const ASSOC_DEF = { kind: 'association', a: E('A'), b: E('B') };
const SEQ_DEF = { kind: 'sequence', steps: [E('A'), E('B')], window: 365 };
const row = (both, a_only, b_only, neither) => ({ n: both + a_only + b_only + neither, both, a_only, b_only, neither });
const seqRow = (ab, ba, same, neither, rest = {}) => { const c = { no_time: 5, kind_mismatch: 5, too_coarse: 5, ...rest }; return { n: 500, both_present: ab + ba + same + neither + c.no_time + c.kind_mismatch + c.too_coarse, a_then_b: ab, b_then_a: ba, same_day: same, neither, ...c }; };   // every class 5 or more, or the display hides the shares (PD-10)

test('G1b association: planted counts give supported, unsupported and insufficient_data; the table is masked and the cells are not in the effect', async () => {
  let r = await recompute(fakeDb({ assoc: row(30, 20, 10, 140) }), 'demo', ASSOC_DEF);
  assert.strictEqual(r.kind, 'association'); assert.strictEqual(r.stat_status, 'supported'); assert.strictEqual(r.tests, 1);
  assert.deepStrictEqual(r.stats.counts, { a: 30, b: 20, c: 10, d: 140 }); assert.ok(Math.abs(r.stats.effect.lift - 3) < 1e-9);
  assert.ok(r.stats.q >= 0 && r.stats.q < 0.05); assert.ok(!('cells' in r.stats.effect));
  assert.strictEqual(classify(r, r).classification, 'remains_supported');                    // the result is the shape classify reads
  r = await recompute(fakeDb({ assoc: row(10, 40, 40, 160) }), 'demo', ASSOC_DEF); assert.strictEqual(r.stat_status, 'unsupported');
  r = await recompute(fakeDb({ assoc: row(3, 60, 40, 200) }), 'demo', ASSOC_DEF);
  assert.deepStrictEqual([r.stat_status, r.stats.counts.a, r.stats.counts.b, r.stats.q, r.stats.effect], ['insufficient_data', '<5', 60, null, {}]);   // a hidden number stays hidden
  assert.ok(r.reasons.includes('small_cell'));
});
test('G1b association: the count query gets the batch and the two codes; parameters come from the definition', async () => {
  const db = fakeDb({ assoc: row(30, 20, 10, 140) });
  await recompute(db, 'demo', { ...ASSOC_DEF, parameters: { min_exposed: 60 } });
  assert.deepStrictEqual(db.calls[0].values, [SY, 'A', SY, 'B']); assert.match(db.calls[0].text, /cce_demo/);
  const r = await recompute(fakeDb({ assoc: row(30, 20, 10, 140) }), 'demo', { ...ASSOC_DEF, parameters: { min_exposed: 60 } });
  assert.deepStrictEqual([r.stat_status, r.reasons], ['insufficient_data', ['too_few_exposed']]);   // 50 exposed, 60 needed
});
test('G1b sequence: order counts give the direction share, status and window; direction_min is an option', async () => {
  const db = fakeDb({ seq: seqRow(40, 10, 5, 20) });
  let r = await recompute(db, 'demo', SEQ_DEF);
  assert.deepStrictEqual([r.kind, r.stat_status], ['sequence', 'supported']); assert.ok(Math.abs(r.stats.effect.direction_share - 0.8) < 1e-9);
  assert.strictEqual(db.calls[0].values[4], 365); assert.strictEqual(r.time_summary.window_days, 365); assert.ok(!('cells' in r.stats.effect));
  assert.strictEqual(classify(r, r).classification, 'remains_supported');
  assert.strictEqual((await recompute(fakeDb({ seq: seqRow(40, 10, 5, 20) }), 'demo', SEQ_DEF, { direction_min: 0.9 })).stat_status, 'weak');
  assert.strictEqual((await recompute(fakeDb({ seq: seqRow(26, 24, 5, 20) }), 'demo', SEQ_DEF)).stat_status, 'unsupported');
  assert.strictEqual((await recompute(fakeDb({ seq: seqRow(40, 10, 5, 20) }), 'demo', { ...SEQ_DEF, window: 'd90' })).time_summary.window_days, require('../cascade-time').windowOf('d90'));
});
test('G1b sequence: a count under 5 (a zero too, as the miner masks it) hides the shares, ratio, p and q', async () => {
  const r = await recompute(fakeDb({ seq: seqRow(40, 10, 2, 20) }), 'demo', SEQ_DEF);
  assert.deepStrictEqual([r.stats.counts.same_day, r.stats.effect.direction_share, r.stats.effect.ratio, r.stats.effect.p, r.stats.q], ['<5', null, null, null, null]);
  assert.ok(!('cells' in r.stats.effect)); assert.ok(!JSON.stringify(r).includes('"same_day":2'));
  assert.strictEqual((await recompute(fakeDb({ seq: seqRow(40, 10, 5, 20, { no_time: 0 }) }), 'demo', SEQ_DEF)).stats.effect.direction_share, null);
  const shown = await recompute(fakeDb({ seq: seqRow(40, 10, 5, 20) }), 'demo', SEQ_DEF), c = classify(shown, r);
  assert.deepStrictEqual([c.classification, c.reasons], ['insufficient_data', ['hidden_number']]);   // no verdict from a hidden number
});
test('G1b: what the counts cannot express and other kinds are refused with a plain code; bad input is refused', async () => {
  const db = fakeDb({ assoc: row(30, 20, 10, 140) });
  const refused = async (def, code, re, o) => assert.rejects(recompute(db, 'demo', def, o), (e) => e.code === code && re.test(e.message));
  await refused({ ...ASSOC_DEF, scope: { sex: 'female' } }, 'unsupported_definition', /cohort scope/);
  await refused({ ...ASSOC_DEF, a: { ...E('A'), value_rule: { op: '>', value: 6.5, unit: '%' } } }, 'unsupported_definition', /value rule/);
  await refused({ ...ASSOC_DEF, window: 90 }, 'unsupported_definition', /window/);
  await refused({ kind: 'sequence', steps: [E('A'), E('B'), E('C')], window: 365 }, 'unsupported_definition', /two steps/);
  await refused({ ...SEQ_DEF, max_gap_days: 30 }, 'unsupported_definition', /gap/);
  await refused({ kind: 'anomaly', mode: 'pair', elements: [E('A'), E('B')] }, 'no_recompute', /anomaly/);
  await refused({ kind: 'temporal', anchor: E('A'), measure: E('L'), pre_days: 30, post_days: 30 }, 'no_recompute', /temporal/);
  await refused({ kind: 'nope' }, 'invalid', /invalid definition/); await refused(null, 'invalid', /invalid definition/);
  await refused(ASSOC_DEF, 'invalid', /not an option/, { x: 1 });
  await assert.rejects(recompute(db, 'x; DROP TABLE', ASSOC_DEF), (e) => e.code === 'invalid' && /batch/i.test(e.message));
  await assert.rejects(recompute({}, 'demo', ASSOC_DEF), (e) => e.code === 'invalid');
  assert.strictEqual(db.calls.length, 0, 'nothing was queried for a refused definition');
});
