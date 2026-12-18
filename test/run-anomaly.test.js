// Row C11g tests: runAnomaly on the planted fixture (counts built in memory from the bundle: no database). Leads only: never a finding.
// Run: node --test test/run-anomaly.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runAnomaly, readRunParams } = require('../run');

const DIR = path.join(__dirname, 'fixtures', 'planted');
const bundle = JSON.parse(fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'));
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const res = bundle.entry.map((e) => e.resource).filter((r) => r.resourceType !== 'Patient');
const els = new Map();
for (const r of res) {
  const c = r.code.coding[0], k = `${c.system}|${c.code}`;
  if (!els.has(k)) els.set(k, { system: c.system, code: c.code, set: new Set(), vals: [] });
  els.get(k).set.add(r.subject.reference.replace('Patient/', ''));
  if (r.valueQuantity) els.get(k).vals.push({ id: r.subject.reference.replace('Patient/', ''), value: r.valueQuantity.value, unit: r.valueQuantity.unit });
}
const dictionary = [...els.values()].map((e) => ({ resource: 'Any', system: e.system, code: e.code, display: '', count: e.set.size, patients: e.set.size }));
const setOf = (e) => els.get(`${e.system}|${e.code}`).set;
let counted = 0;
const source = {
  dictionary: async () => dictionary,
  pairCounts: async (p) => { counted += 1; const A = setOf(p.a), B = setOf(p.b), both = [...A].filter((x) => B.has(x)).length; return { n: X.patients, both, a_only: A.size - both, b_only: B.size - both, neither: X.patients - A.size - B.size + both }; },
  outlierItems: async () => els.get(`http://loinc.org|${X.association_dm2_hba1c.loinc}`).vals
};
const code = (k) => X.codes[k].code, LOINC = X.association_dm2_hba1c.loinc;
const P = (kinds, over) => readRunParams(kinds, over).params;
const BASE = { unexpected: { min_exposed: 15, min_residual: 1, q_max: 0.2 }, rare: { min_exposed: 15 } };
const has = (it, x, y) => [it.pair.a.code, it.pair.b.code].sort().join() === [x, y].sort().join();

test('unexpected list on the planted data: HbA1c with rhinitis and with sprain only (14/6/6/14, residual 4 over sqrt 10); the no-effect control and the small-cell DM2 pair are not listed', async () => {
  const r = await runAnomaly(source, P(['unexpected', 'rare'], BASE));
  assert.deepStrictEqual([r.kind, r.result, r.tests, r.unexpected.tests, r.unexpected.untested.length, r.unexpected.items.length], ['anomaly', 'needs_investigation', 9, 9, 6, 2]);
  for (const i of r.unexpected.items) {
    assert.ok([code('rhinitis'), code('sprain')].some((c) => has(i, LOINC, c)));
    assert.deepStrictEqual([i.table, i.hidden, i.n, i.expected, i.direction], [{ a: 14, b: 6, c: 6, d: 14 }, [], 40, 10, 'more']);
    assert.ok(Math.abs(i.p - 0.0256) < 5e-4 && Math.abs(i.q - 0.1154) < 5e-4);
  }
  assert.ok(!r.unexpected.items.some((i) => has(i, code('rhinitis'), code('sprain'))) && !r.unexpected.items.some((i) => has(i, code('dm2'), LOINC)));
});

test('rare list: DM2 never with obesity or HTN, HbA1c never with HTN; masked, they stay listed with <5 and no total, expected or never_together; owner view shows 0 and 8', async () => {
  const m = await runAnomaly(source, P(['rare'], { rare: BASE.rare }));
  assert.deepStrictEqual([m.rare.listed, m.unexpected, m.tests], [3, null, 0]);
  for (const i of m.rare.items) assert.deepStrictEqual([i.table.a, i.n, i.expected, i.gap, i.never_together, i.masked], ['<5', null, null, null, null, true]);
  const o = await runAnomaly(source, P(['rare'], { rare: BASE.rare }), { mask: false });
  o.rare.items.forEach((i) => assert.deepStrictEqual([i.table.a, i.expected, i.gap, i.never_together], [0, 8, 8, true]));
});

test('one pass of counts serves both lists: each candidate pair is counted once, not once per list', async () => {
  counted = 0;
  const r = await runAnomaly(source, P(['unexpected', 'rare'], BASE));
  assert.deepStrictEqual([counted, r.candidates.total_pairs, r.candidates.elements_considered], [15, 15, 6]);
});

test('outliers: the 20 planted HbA1c values are all 8.2, so there is no spread and nobody is flagged; the masked view gives counts only', async () => {
  const o = await runAnomaly(source, P(['outlier'], { outlier: { kind: 'value', unit: '%' } }), { mask: false });
  assert.deepStrictEqual([o.outliers.status, o.outliers.result, o.outliers.counts.usable, o.outliers.flagged, o.outliers.median], ['no_spread', 'needs_investigation', 20, 0, 8.2]);
  assert.deepStrictEqual([o.unexpected, o.rare, o.candidates, o.tests], [null, null, null, 0]);
  const m = await runAnomaly(source, P(['outlier'], { outlier: { kind: 'value', unit: '%' } }));
  assert.deepStrictEqual([m.outliers.items, m.outliers.median, m.outliers.flagged], [null, null, '<5']);
});

test('a planted outlier (one 14.9 beside nineteen 8.x values) is flagged high with its id for the owner only', async () => {
  const items = [...Array(19)].map((_, i) => ({ id: `p${i}`, value: 8 + (i % 4) * 0.1, unit: '%' })).concat([{ id: 'p19', value: 14.9, unit: '%' }]);
  const src = { ...source, outlierItems: async () => items };
  const prm = P(['outlier'], { outlier: { kind: 'value', unit: '%' } });
  const o = await runAnomaly(src, prm, { mask: false });
  assert.deepStrictEqual([o.outliers.items.map((i) => [i.id, i.direction]), o.outliers.flagged], [[['p19', 'high']], 1]);
  const m = await runAnomaly(src, prm);
  assert.ok(!JSON.stringify(m).includes('p19'));
});

test('never a finding: no status word of the other kinds, no causal wording; cap truncates; progress, cancel and bad input are handled', async () => {
  const r = await runAnomaly(source, P(['unexpected', 'rare'], BASE));
  assert.ok(!/supported|unsupported|weak|caus/i.test(JSON.stringify(r)));
  const c = await runAnomaly(source, P(['unexpected'], { unexpected: { ...BASE.unexpected, max_items: 1 } }));
  assert.deepStrictEqual([c.unexpected.items.length, c.unexpected.kept, c.unexpected.truncated], [1, 2, true]);
  const seen = [];
  await runAnomaly(source, P(['rare'], { rare: BASE.rare }), { onProgress: (d, t) => seen.push([d, t]) });
  assert.deepStrictEqual(seen[seen.length - 1], [15, 15]);
  let n = 0;
  await assert.rejects(runAnomaly(source, P(['rare'], { rare: BASE.rare }), { isCancelled: () => ++n > 3 }), (e) => e.code === 'cancelled');
  await assert.rejects(runAnomaly(source, {}), /at least one/);
  await assert.rejects(runAnomaly({ dictionary: async () => [] }, P(['rare'], { rare: BASE.rare })), /source needs/);
  await assert.rejects(runAnomaly({ dictionary: async () => [], pairCounts: async () => ({}) }, P(['outlier'], { outlier: { kind: 'value', unit: '%' } })), /outlierItems/);
});
