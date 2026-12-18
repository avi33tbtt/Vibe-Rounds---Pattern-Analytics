// Row C11d tests: runAssociation on the planted fixture (counts from an injected source built in memory from the bundle: no database).
// Run: node --test test/run-association.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { runAssociation, readRunParams } = require('../run');
const M = require('../miner-assoc');

const DIR = path.join(__dirname, 'fixtures', 'planted');
const bundle = JSON.parse(fs.readFileSync(path.join(DIR, 'bundle.json'), 'utf8'));
const X = JSON.parse(fs.readFileSync(path.join(DIR, 'expected.json'), 'utf8'));
const res = bundle.entry.map((e) => e.resource).filter((r) => r.resourceType !== 'Patient');
const els = new Map();
for (const r of res) {
  const c = r.code.coding[0], k = `${c.system}|${c.code}`;
  if (!els.has(k)) els.set(k, { system: c.system, code: c.code, set: new Set() });
  els.get(k).set.add(r.subject.reference.replace('Patient/', ''));
}
const dictionary = [...els.values()].map((e) => ({ resource: 'Any', system: e.system, code: e.code, display: '', count: e.set.size, patients: e.set.size }));
const setOf = (e) => els.get(`${e.system}|${e.code}`).set;
const calls = [];
const source = {
  dictionary: async () => dictionary,
  pairCounts: async (p) => {
    calls.push(p);
    const A = setOf(p.a), B = setOf(p.b), both = [...A].filter((x) => B.has(x)).length;
    return { n: X.patients, both, a_only: A.size - both, b_only: B.size - both, neither: X.patients - A.size - B.size + both };
  }
};
const assoc = (over) => readRunParams(['association'], { association: over }).params.association;
const find = (items, x, y) => items.find((r) => [r.pair.a.code, r.pair.b.code].sort().join() === [x, y].sort().join());
const code = (k) => X.codes[k].code, LOINC = X.association_dm2_hba1c.loinc;

test('planted run at the demo values: 6 pairs, 5 tested, the planted DM2 and HbA1c pair untested because a cell is under 5 (PD-10)', async () => {
  const r = await runAssociation(source, assoc({}));
  assert.deepStrictEqual([r.kind, r.items.length, r.tests, r.candidates.total_pairs, r.candidates.truncated], ['association', 6, 5, 6, false]);
  const p = find(r.items, code('dm2'), LOINC);
  assert.deepStrictEqual([p.status, p.stats, p.q, p.reasons, p.rule.table.b, p.rule.n], ['insufficient_data', null, null, ['small_cell'], '<5', null]);
  assert.deepStrictEqual(r.untested.map((u) => u.reasons), [['small_cell']]);
});

test('no-effect pair (rhinitis, sprain): odds ratio 1, p 1, q 1, unsupported; q is BH over the 5 tested pairs only', async () => {
  const r = await runAssociation(source, assoc({}));
  const n = find(r.items, code('rhinitis'), code('sprain'));
  assert.deepStrictEqual([n.stats.odds_ratio, n.stats.p, n.q, n.status], [1, 1, 1, 'unsupported']);
  r.items.filter((i) => i.stats).forEach((i) => assert.ok(i.q >= i.stats.p && i.q <= 1));
});

test('mask by default: no raw counts in any item; owner view (mask false) adds counts and matches the fixture table', async () => {
  const m = await runAssociation(source, assoc({}));
  m.items.forEach((i) => assert.strictEqual(i.counts, undefined));
  const o = await runAssociation(source, assoc({}), { mask: false });
  const t = X.association_dm2_hba1c.table, c = find(o.items, code('dm2'), LOINC).counts;
  assert.deepStrictEqual([c.both, c.a_only, c.b_only, c.neither], [t.a_and_b, t.a_only, t.b_only, t.neither]);
  assert.deepStrictEqual(o.items.map((i) => i.status), m.items.map((i) => i.status));
});

test('parameters decide: a lower min_exposed adds pairs; max_candidates caps and says so; only the candidate pairs are counted', async () => {
  const all = await runAssociation(source, assoc({ min_exposed: 1 }));
  assert.ok(all.candidates.total_pairs > 6);
  calls.length = 0;
  const cap = await runAssociation(source, assoc({ max_candidates: 2 }));
  assert.deepStrictEqual([cap.items.length, cap.candidates.truncated, calls.length], [2, true, 2]);
});

test('never a cause: statuses are known words; progress is reported; a cancelled run throws and gives nothing partial', async () => {
  const seen = [];
  const r = await runAssociation(source, assoc({}), { onProgress: (d, t) => seen.push([d, t]) });
  r.items.forEach((i) => assert.ok(['supported', 'weak', 'unsupported', 'insufficient_data'].includes(i.status)));
  assert.ok(!/caus/i.test(JSON.stringify(r.items.map((i) => [i.status, i.reasons]))));
  assert.deepStrictEqual([seen.length, seen[seen.length - 1]], [6, [6, 6]]);
  let n = 0;
  await assert.rejects(runAssociation(source, assoc({}), { isCancelled: () => ++n > 2 }), (e) => e.code === 'cancelled');
});

test('bad input is refused: a source without counts, params that are not a block, and no database call from the runner', async () => {
  await assert.rejects(runAssociation({}, assoc({})), /source needs/);
  await assert.rejects(runAssociation(source, null), /association block/);
  await assert.rejects(runAssociation(source, { q_max: 0.05 }), /min_exposed/);
  assert.ok(!/require\(.\.\/db|pg/.test(fs.readFileSync(path.join(__dirname, '..', 'run.js'), 'utf8').split('async function runAssociation')[1].split('module.exports')[0]));
});
