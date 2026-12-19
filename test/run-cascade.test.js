// Row O4b tests: runCascade (the mining step of the cascade kind). No database: an injected source gives the sequences.
// Run: node --test test/run-cascade.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { readRunParams, runCascade } = require('../run');
const { fisherExact, bhFdr } = require('../stats');
const fs = require('fs');
const path = require('path');
const Sa = require('../cascade-strata');
const CT = require('../cascade-test');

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
// a cascade-test result with the cells a (complete), b (partial), c (no step 1, last step recorded), d (no step 1, last step absent); every patient row has an id that must never travel
const tableRun = (n, { a, b, c, d }) => {
  const rows = [];
  const add = (k, cls, steps) => { for (let i = 0; i < k; i++) rows.push({ id: `pid${rows.length}`, class: cls, steps: [...steps] }); };
  add(a, 'complete', Array(n).fill('matched')); add(b, 'partial', ['matched', ...Array(n - 1).fill('absent')]);
  add(c, 'no_first_step', ['absent', ...Array(n - 2).fill('absent'), 'matched']); add(d, 'no_first_step', Array(n).fill('absent'));
  return { patients: rows };
};
const STRONG = { a: 30, b: 10, c: 8, d: 100 };
const NO_STRATA = (h, o) => ({ crude_direction: 'positive', strata: { age_band: [{ stratum: '18 to 44', patients: o.mask ? '<5' : 3, table: { a: '<5', b: '<5', c: '<5', d: '<5' }, measures: null, direction: null, assessable: false, disagrees: null }] }, disagreement: false, disagreement_note: null, reverse_order: { steps: [...h.pattern].reverse(), complete: '<5' }, limitations: ['Strata are crude.'] });
const src = (sequences, extra, cells = () => STRONG, strata = NO_STRATA) => ({
  sequences: async (o) => { src.last = o; return { ok: true, status: null, stopped: false, reasons: [], n: sequences.length, sequences, n_sequences: sequences.length, ...extra }; },
  cascadeTable: async (h, o) => { src.tables.push({ h, o }); return tableRun(h.steps.length, cells(h.pattern.join('>'))); },
  cascadeStrata: async (h, o) => { src.stratified.push({ h, o }); return strata(h, o); }
});
src.tables = []; src.stratified = [];
const find = (r, pt) => r.items.find((i) => i.pattern.join('>') === pt);

test('planted: obesity, then HTN, then CKD is the one cascade; noise and the lone flu are not chained', async () => {
  const r = await runCascade(src(planted()), P());
  assert.deepStrictEqual(r.items.map((i) => i.pattern), [[OB, HT, CK]]);
  assert.deepStrictEqual([r.kind, r.tests, r.untested, r.items[0].patients, r.items[0].status, r.items[0].rule.ok, r.items[0].label], ['cascade', 1, 0, 20, 'supported', true, 'exploratory']);
  assert.ok(r.tree.nodes.some((n) => n.pattern.join('>') === `${OB}>${HT}` && n.patients === 30));
  assert.ok(!r.tree.nodes.some((n) => n.pattern.includes(RA)));
  assert.ok(!r.tree.nodes.some((n) => n.pattern.includes(FL) && n.length > 1));
  assert.deepStrictEqual([r.candidates.truncated, r.candidates.cascades, r.candidates.patterns], [false, 1, r.tree.nodes.length]);
});

test('the source gets the options of the run, and the parameters are the stored ones', async () => {
  const got = [], cancel = () => false;
  await runCascade(src(planted()), P(), { isCancelled: cancel, onProgress: (d, t) => got.push([d, t]), scope: { mode: 'all' } });
  src.last.onProgress({ phase: 'rows', done: 3, total: 8 });   // the buildSequences shape becomes (done, total)
  assert.deepStrictEqual([src.last.isCancelled === cancel, src.last.scope, src.last.params.max_length, got.pop()], [true, { mode: 'all' }, 4, [3, 8]]);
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
  assert.deepStrictEqual([find(r, `${OB}>${HT}`).status, find(r, `${OB}>${HT}`).rule.ok], ['supported', true]);
  assert.deepStrictEqual([find(r, `${HT}>${CK}`).status, find(r, `${HT}>${CK}`).rule.ok, find(r, `${HT}>${CK}`).reasons.length], ['insufficient_data', false, 1]);
});

test('masked by default: no exact count field, no sequences, no patient id or step time; mask false (owner) adds the exact count', async () => {
  const seqs = planted().map((sq, i) => sq.map((st) => ({ ...st, patient: `p${i}` })));   // an id on a step must never travel
  const r = await runCascade(src(seqs), P());
  const text = JSON.stringify(r);
  assert.ok(!('sequences' in r) && !text.includes('"p1"') && !text.includes('pid') && !text.includes('2020-01') && !('counts' in r.items[0]));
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

const STUBS = { cascadeTable: async () => ({ patients: [] }), cascadeStrata: async () => ({ strata: {} }) };

test('not ok from the source (too few patients): no items, insufficient_data, nothing tested', async () => {
  const r = await runCascade({ ...STUBS, sequences: async () => ({ ok: false, status: 'insufficient_data', reasons: ['too few patients'], sequences: [] }) }, P());
  assert.deepStrictEqual([r.items, r.tests, r.status, r.reasons, r.tree], [[], 0, 'insufficient_data', ['too few patients'], null]);
});

test('cancel: before, from the source (stopped), or after the source gives code cancelled and nothing', async () => {
  await assert.rejects(runCascade(src(planted()), P(), { isCancelled: () => true }), { code: 'cancelled' });
  await assert.rejects(runCascade({ ...STUBS, sequences: async () => ({ ok: false, stopped: true, status: 'stopped' }) }, P()), { code: 'cancelled' });
  let calls = 0;
  await assert.rejects(runCascade(src(planted()), P(), { isCancelled: () => ++calls > 1 }), { code: 'cancelled' });
});

test('bad input is refused', async () => {
  await assert.rejects(runCascade({}, P()), /sequences\(options\)/);
  await assert.rejects(runCascade({ sequences: async () => ({}), cascadeTable: async () => ({}) }, P()), /cascadeStrata/);
  await assert.rejects(runCascade(src([]), 'x'), /cascade block/);
  await assert.rejects(runCascade({ ...STUBS, sequences: async () => 'x' }, P()), /buildSequences/);
});

// ---- O4c: crude table, FDR, status ----
const GROUPS3 = () => [...rep(8, () => [St(1, 'S|a'), St(5, 'S|b')]), ...rep(8, () => [St(1, 'S|c'), St(5, 'S|d')]), ...rep(8, () => [St(1, 'S|e'), St(5, 'S|f')])];
const CELLS = { 'S|a>S|b': STRONG, 'S|c>S|d': { a: 14, b: 12, c: 12, d: 14 }, 'S|e>S|f': { a: 3, b: 9, c: 9, d: 40 } };   // strong; weak; a under 5

test('BH q is over exactly the tested cascades; the one with a under min_cell is insufficient and not in m', async () => {
  const r = await runCascade(src(GROUPS3(), undefined, (k) => CELLS[k]), P(), { mask: false });
  const by = (k) => r.items.find((i) => i.pattern.join('>') === k);
  assert.deepStrictEqual([r.tests, r.untested, by('S|e>S|f').status, by('S|e>S|f').rule.ok, by('S|e>S|f').q], [2, 1, 'insufficient_data', false, null]);
  const p1 = fisherExact(30, 10, 8, 100), p2 = fisherExact(14, 12, 12, 14), q = bhFdr([p1, p2]);
  assert.ok(Math.abs(by('S|a>S|b').q - q[0]) < 1e-12 && Math.abs(by('S|c>S|d').q - q[1]) < 1e-12);
  assert.ok(by('S|c>S|d').q >= by('S|a>S|b').q && q[0] !== p1 * 3);   // m is 2, not 3
});

test('status: supported needs q <= q_max and an odds ratio interval above 1; a weak or a negative cascade is unsupported with reasons', async () => {
  const cells = { 'S|a>S|b': STRONG, 'S|c>S|d': { a: 14, b: 12, c: 12, d: 14 }, 'S|e>S|f': { a: 5, b: 30, c: 40, d: 10 } };   // strong; weak; negative
  const r = await runCascade(src(GROUPS3(), undefined, (k) => cells[k]), P(), { mask: false });
  const by = (k) => r.items.find((i) => i.pattern.join('>') === k);
  assert.deepStrictEqual([by('S|a>S|b').status, by('S|a>S|b').reasons], ['supported', []]);
  assert.deepStrictEqual([by('S|c>S|d').status, by('S|c>S|d').reasons], ['unsupported', ['q above q_max', 'odds ratio interval not above 1']]);
  assert.strictEqual(by('S|e>S|f').status, 'unsupported');
  assert.ok(by('S|e>S|f').q <= 0.05 && by('S|e>S|f').reasons.join() === 'odds ratio interval not above 1');   // significant, but the wrong direction
  assert.ok(by('S|a>S|b').measures.odds_ratio > 30 && by('S|a>S|b').table.a === 30);
});

test('a hidden cell hides what rests on it: no measures, no q; the status is still the true one; the owner sees them', async () => {
  const hiddenCells = () => ({ a: 30, b: 10, c: 2, d: 100 });   // c under 5
  const r = await runCascade(src(planted(), undefined, hiddenCells), P());
  const it = r.items[0];
  assert.deepStrictEqual([it.table.c, it.table.a, it.measures, it.q, it.status, r.tests], ['<5', 30, null, null, 'supported', 1]);
  const owner = await runCascade(src(planted(), undefined, hiddenCells), P(), { mask: false });
  assert.deepStrictEqual([owner.items[0].table.c, typeof owner.items[0].q, owner.items[0].measures !== null], [2, 'number', true]);
});

test('the source is asked for the tested cascades only, with steps, window and gaps; progress counts them', async () => {
  src.tables.length = 0;
  const got = [];
  await runCascade(src(GROUPS3(), undefined, (k) => CELLS[k]), P({ window_days: 200, max_gap_days: 30 }), { onProgress: (d, t) => got.push([d, t]) });
  assert.strictEqual(src.tables.length, 3);   // all three pass the first rule (8 patients); the third fails the table rule after the call
  assert.deepStrictEqual(src.tables[0].h, { pattern: ['S|a', 'S|b'], steps: [{ system: 'S', code: 'a' }, { system: 'S', code: 'b' }], window_days: 200, max_gap_days: 30 });
  assert.deepStrictEqual(got.slice(-3), [[1, 3], [2, 3], [3, 3]]);
});

test('cancel between cascades gives code cancelled; a bad table is refused', async () => {
  let n = 0;
  await assert.rejects(runCascade(src(GROUPS3(), undefined, (k) => CELLS[k]), P(), { isCancelled: () => { n += 1; return n > 4; } }), { code: 'cancelled' });
  await assert.rejects(runCascade({ ...src(planted()), cascadeTable: async () => ({}) }, P()), /cascade-test result/);
});

// ---- O4d: strata ----
const SNOMED = 'http://snomed.info/sct', CAT = `${SNOMED}|CAT`, OA = `${SNOMED}|OA`;
const X = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'flagship', 'expected.json'), 'utf8'));
function confounded() {   // the planted age-only link of the flagship fixture: crude odds ratio 2, none inside the age bands (cascade-strata tests use the same numbers)
  const f = X.A.age_only_cataract_oa, events = [], patients = [];
  let n = 0;
  const add = (birth, tbl) => {
    for (const [k, count] of Object.entries({ both: tbl.a_and_b, a: tbl.a_only, b: tbl.b_only, none: tbl.neither })) {
      for (let i = 0; i < count; i++) {
        const id = `pt${++n}`;
        patients.push({ id, birth, gender: n % 2 ? 'female' : 'male' });
        if (k === 'both' || k === 'a') events.push({ patient: id, resource: 'Condition', system: SNOMED, code: 'CAT', t: '2020-01-01', t_precision: 'day', value_num: null, unit: null, status: 'active' });
        if (k === 'both' || k === 'b') events.push({ patient: id, resource: 'Condition', system: SNOMED, code: 'OA', t: k === 'both' ? '2020-01-11' : '2020-01-01', t_precision: 'day', value_num: null, unit: null, status: 'active' });
        events.push({ patient: id, resource: 'Encounter', system: null, code: null, t: '2024-01-01', t_precision: 'day', value_num: null, unit: null, status: 'finished' });
      }
    }
  };
  add('1950-01-01', f.old); add('1990-01-01', f.young);
  return { events, patients };
}
const realSource = () => {
  const { events, patients } = confounded();
  const hypOf = (h) => ({ steps: h.steps, window: h.window_days });   // the source maps the run's hypothesis to the one of cascade-def.js
  return {
    sequences: async () => ({ ok: true, stopped: false, reasons: [], n: 200, n_sequences: 200, sequences: rep(40, () => [St(1, CAT), St(11, OA)]) }),
    cascadeTable: async (h) => CT.runCascade(events, patients, hypOf(h)),
    cascadeStrata: async (h, o) => Sa.stratify(events, patients, hypOf(h), { mask: o.mask })
  };
};

test('O4d with the real strata: the crude cascade is supported, but the age strata point the other way and say so', async () => {
  const r = await runCascade(realSource(), P(), { mask: false });
  const it = r.items[0];
  assert.deepStrictEqual(it.pattern, [CAT, OA]);
  assert.deepStrictEqual([it.crude_direction, it.strata_disagreement, it.disagreeing.some((d) => d.dimension === 'age_band' && d.stratum === '65 and over')], ['positive', true, true]);
  assert.match(it.strata_note, /other way/);
  assert.ok(it.strata.sex.length >= 1 && it.strata.encounters.length >= 1 && it.strata.observation.length >= 1);
  assert.deepStrictEqual([it.reverse_order.steps.length, it.strata_limitations.length > 0], [2, true]);
  assert.strictEqual(r.tests, 1);   // strata do not change the test count or q
});

test('O4d masked: the young stratum is withheld and cannot be assessed; the old one still shows the disagreement; no patient id travels', async () => {
  const r = await runCascade(realSource(), P());
  const it = r.items[0], young = it.strata.age_band.find((x) => x.stratum === '18 to 44'), old = it.strata.age_band.find((x) => x.stratum === '65 and over');
  assert.deepStrictEqual([young.table.a, young.measures, young.assessable, young.disagrees, old.disagrees, it.strata_disagreement], ['<5', null, false, null, true, true]);
  assert.ok(!JSON.stringify(r).includes('"pt1"'));
});

test('O4d: strata are asked for the tested cascades only, with the same hypothesis and the run mask', async () => {
  src.stratified.length = 0;
  await runCascade(src(GROUPS3(), undefined, (k) => CELLS[k]), P({ window_days: 200 }), { mask: true });
  assert.strictEqual(src.stratified.length, 2);   // S|e>S|f has a under 5 in its table: not tested, no strata
  assert.deepStrictEqual([src.stratified[0].h.window_days, src.stratified[0].h.pattern, src.stratified[0].o.mask], [200, ['S|a', 'S|b'], true]);
  const r = await runCascade(src(GROUPS3(), undefined, (k) => CELLS[k]), P(), { mask: false });
  assert.strictEqual(r.items.find((i) => i.pattern.join('>') === 'S|e>S|f').strata, undefined);
});

test('O4d: an unmasked small count from the source is refused when the mask is on (PD-10); fine for the owner', async () => {
  const leaky = (h) => ({ ...NO_STRATA(h, { mask: false }) });   // a source that ignored the mask: patients 3, cells numbers
  const leakyTable = () => { const r = NO_STRATA({ pattern: ['x', 'y'] }, { mask: false }); r.strata.age_band[0].table = { a: 3, b: 2, c: 1, d: 0 }; return r; };
  await assert.rejects(runCascade(src(planted(), undefined, undefined, leaky), P()), /not masked/);
  await assert.rejects(runCascade(src(planted(), undefined, undefined, () => leakyTable()), P()), /not masked/);
  await assert.doesNotReject(runCascade(src(planted(), undefined, undefined, leaky), P(), { mask: false }));
  await assert.rejects(runCascade(src(planted(), undefined, undefined, () => ({})), P()), /stratify result/);
});
