// Row O5a tests: the scope modes of the cascade miner (PD-22): modeResources, the optional resources filter of both queries and of buildSequences.
// A fake pool applies the filter itself, so the two passes are checked against the same rows. Run: node --test test/miner-cascade-mode.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { modeResources, resourcesOf, elementPatientCountsQuery, sequenceRowsQuery, buildSequences } = require('../miner-cascade');

const WRITES = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT)\b/i;

test('O5a modeResources: the three v1 modes, a copy each time, anything else refused', () => {
  assert.deepStrictEqual([modeResources('conditions'), modeResources('observations'), modeResources('mixed')], [['Condition'], ['Observation'], ['Condition', 'Observation']]);
  modeResources('mixed').push('x');
  assert.deepStrictEqual(modeResources('mixed'), ['Condition', 'Observation']);
  for (const bad of ['all', 'Mixed', '', undefined, null, 3, 'toString', '__proto__']) assert.throws(() => modeResources(bad), /mode must be/);
});

test('O5a resourcesOf: no list means every type; a list is checked and sorted; medications wait for later', () => {
  assert.strictEqual(resourcesOf(undefined), null);
  assert.deepStrictEqual(resourcesOf(['Observation', 'Condition']), ['Condition', 'Observation']);
  for (const bad of [[], ['Condition', 'Condition'], ['MedicationRequest'], 'Condition', ['Condition', 'Observation', 'Procedure'], [1]]) assert.throws(() => resourcesOf(bad), /resources must be/);
});

test('O5a queries: without a list they are the same as before; with one the types travel as ONE value array, parameterised', () => {
  const plain = elementPatientCountsQuery('o5atest', 3, 16), cond = elementPatientCountsQuery('o5atest', 3, 16, ['Condition']);
  assert.deepStrictEqual(plain.values, [16, 3]);
  assert.ok(!plain.text.includes('resource ='));
  assert.deepStrictEqual(cond.values, [16, 3, ['Condition']]);
  assert.ok(cond.text.includes('resource = ANY($3::text[])') && !cond.text.includes('Condition'));
  const els = [{ system: 'S', code: 'a' }];
  const rp = sequenceRowsQuery('o5atest', els, 1, 4), rm = sequenceRowsQuery('o5atest', els, 1, 4, ['Observation', 'Condition']);
  assert.strictEqual(rp.values.length, 4);
  assert.ok(!rp.text.includes('resource = ANY'));
  assert.deepStrictEqual(rm.values.slice(4), [['Condition', 'Observation']]);
  assert.ok(rm.text.includes('resource = ANY($5::text[])') && !rm.text.includes('Observation'));
  for (const q of [plain, cond, rp, rm]) assert.ok(/^SELECT /.test(q.text) && !WRITES.test(q.text) && q.values.every((v) => v !== undefined));
  assert.throws(() => elementPatientCountsQuery('o5atest', 0, 4, ['Procedure']), /resources must be/);
  assert.throws(() => sequenceRowsQuery('o5atest', els, 0, 4, []), /resources must be/);
});

// 12 patients: each has a Condition 'S|dx' on day 1 and an Observation 'S|lab' on day 5; 3 more have a Condition 'S|rare' only (under the minimum).
const D = (n) => `2020-01-${String(n).padStart(2, '0')}`;
const ROWS = [];
for (let i = 0; i < 12; i++) { ROWS.push({ patient: `p${i}`, resource: 'Condition', system: 'S', code: 'dx', t: D(1), t_precision: 'day', encounter: null }); ROWS.push({ patient: `p${i}`, resource: 'Observation', system: 'S', code: 'lab', t: D(5), t_precision: 'day', encounter: null }); }
for (let i = 12; i < 15; i++) ROWS.push({ patient: `p${i}`, resource: 'Condition', system: 'S', code: 'rare', t: D(2), t_precision: 'day', encounter: null });
const fakePool = () => {
  const sent = [];
  return { sent, query: async (text, values) => {
    sent.push({ text, values });
    const use = text.includes('resource = ANY') ? values[values.length - 1] : null;
    const keep = (r) => !use || use.includes(r.resource);
    const inBucket = () => true;                                  // one bucket (buckets = 1): every patient is in it
    if (text.includes('GROUP BY system, code')) {
      const all = new Set(ROWS.map((r) => r.patient)), by = new Map();
      for (const r of ROWS.filter(keep)) { const k = `${r.system}|${r.code}`; if (!by.has(k)) by.set(k, new Set()); by.get(k).add(r.patient); }
      return { rows: [...by.entries()].map(([k, v]) => ({ system: k.split('|')[0], code: k.split('|')[1], patients: v.size, n: all.size })) };
    }
    const [sys, code] = [values[2], values[3]];
    return { rows: ROWS.filter((r) => inBucket(r) && keep(r) && sys.some((s, i) => s === r.system && code[i] === r.code)) };
  } };
};
const P = { min_patients: 5 };

test('O5a buildSequences: no list = every type (as before); conditions and observations see only their own rows; both passes use one list', async () => {
  const all = await buildSequences(fakePool(), 'o5atest', P, { buckets: 1 });
  assert.deepStrictEqual([all.ok, all.kept.map((k) => k.element), all.n_sequences], [true, ['S|dx', 'S|lab'], 12]);
  assert.deepStrictEqual(all.sequences[0].map((s) => s.elements), [['S|dx'], ['S|lab']]);

  const pool = fakePool();
  const c = await buildSequences(pool, 'o5atest', P, { buckets: 1, resources: modeResources('conditions') });
  assert.deepStrictEqual([c.kept.map((k) => k.element), c.n_sequences, c.sequences[0].map((s) => s.elements)], [['S|dx'], 12, [['S|dx']]]);
  assert.ok(pool.sent.every((q) => Array.isArray(q.values[q.values.length - 1]) && q.values[q.values.length - 1].join() === 'Condition'));   // both passes, the same list
  assert.strictEqual(pool.sent.length, 2);

  const o = await buildSequences(fakePool(), 'o5atest', P, { buckets: 1, resources: modeResources('observations') });
  assert.deepStrictEqual([o.kept.map((k) => k.element), o.sequences[0].map((s) => s.elements)], [['S|lab'], [['S|lab']]]);

  const m = await buildSequences(fakePool(), 'o5atest', P, { buckets: 1, resources: modeResources('mixed') });
  assert.deepStrictEqual([m.kept.map((k) => k.element), m.n_sequences], [['S|dx', 'S|lab'], 12]);
});

test('O5a: the eligible patients n is the same in every mode (one denominator for the support share)', async () => {
  const ns = [];
  for (const mode of ['conditions', 'observations', 'mixed']) ns.push((await buildSequences(fakePool(), 'o5atest', P, { buckets: 1, resources: modeResources(mode) })).n);
  assert.deepStrictEqual(ns, [15, 15, 15]);
});

test('O5a: a bad resources list is refused before any query is sent', async () => {
  const pool = fakePool();
  await assert.rejects(buildSequences(pool, 'o5atest', P, { buckets: 1, resources: ['Procedure'] }), /resources must be/);
  await assert.rejects(buildSequences(pool, 'o5atest', P, { buckets: 1, resources: [] }), /resources must be/);
  assert.strictEqual(pool.sent.length, 0);
});

test('O5a: a mode with nothing frequent is insufficient_data, not an empty success', async () => {
  const r = await buildSequences(fakePool(), 'o5atest', { min_patients: 13 }, { buckets: 1, resources: modeResources('conditions') });
  assert.deepStrictEqual([r.ok, r.status, r.reasons, r.sequences], [false, 'insufficient_data', ['no_frequent_elements'], []]);
});
