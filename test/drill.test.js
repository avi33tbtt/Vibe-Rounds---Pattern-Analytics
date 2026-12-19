// Row C14c tests: drill.js sampleRefs. Fake pool only; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/drill.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sampleRefs, refsQuery, MAX_LIMIT, DEFAULT_LIMIT } = require('../drill');

if (!process.env.SMOKE_DATABASE_URL) console.log('SKIP drill PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');
const pair = { a: { system: 'S', code: 'a' }, b: { system: 'S', code: 'b' } };
const fake = (rows) => { const calls = []; return { calls, query: async (text, values) => { calls.push({ text, values }); return { rows }; } }; };
const ROWS = [{ ok: true, resource: 'Condition', source_ref: 'c1' }, { ok: true, resource: 'Observation', source_ref: 'o9' }];

test('one parameterised SELECT; codes, minimum cell and cap travel as values; default cap 20', async () => {
  const db = fake(ROWS);
  const r = await sampleRefs(db, 'demo', pair, { kind: 'association' });
  assert.deepStrictEqual([db.calls.length, db.calls[0].values, r.cap], [1, ['S', 'a', 'S', 'b', 5, DEFAULT_LIMIT], 20]);
  assert.ok(/^\s*WITH/.test(db.calls[0].text) && !/INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT/i.test(db.calls[0].text));
  assert.ok(!db.calls[0].text.includes("'a'") && db.calls[0].text.includes('FROM cce_demo'));
});

test('answer holds only resource and source_ref; no patient id, date or value', async () => {
  const r = await sampleRefs(fake(ROWS.map((x) => ({ ...x, patient: 'P1', t: '2020-01-01', value_num: 3 }))), 'demo', pair, { kind: 'sequence' });
  assert.deepStrictEqual(r.refs, [{ resource: 'Condition', source_ref: 'c1' }, { resource: 'Observation', source_ref: 'o9' }]);
  assert.ok(!/P1|2020|value/.test(JSON.stringify(r)));
});

test('a small cell (ok false) is refused with small_cell and shows no reference', async () => {
  for (const kind of ['association', 'sequence', 'unexpected', 'rare']) {
    await assert.rejects(sampleRefs(fake([{ ok: false, resource: null, source_ref: null }]), 'demo', pair, { kind }), { code: 'small_cell' });
  }
  await assert.rejects(sampleRefs(fake([{ ok: false, resource: 'Condition', source_ref: 'leak' }]), 'demo', pair, { kind: 'rare' }), { code: 'small_cell' });
});

test('cap: whole number 1 to 50, never clamped; the list is cut at the cap', async () => {
  for (const limit of [0, 51, 1.5, '5', NaN]) await assert.rejects(sampleRefs(fake(ROWS), 'demo', pair, { kind: 'rare', limit }), /limit/);
  assert.strictEqual((await sampleRefs(fake(ROWS), 'demo', pair, { kind: 'rare', limit: 1 })).refs.length, 1);
  assert.strictEqual((await sampleRefs(fake(ROWS), 'demo', pair, { kind: 'rare', limit: MAX_LIMIT })).cap, 50);
});

test('temporal, rate and outlier have no drill-down; bad kind, batch and pair are refused', async () => {
  for (const kind of ['temporal', 'rate', 'outlier']) await assert.rejects(sampleRefs(fake(ROWS), 'demo', pair, { kind }), { code: 'no_drilldown' });
  await assert.rejects(sampleRefs(fake(ROWS), 'demo', pair, { kind: 'x' }), { code: 'invalid' });
  await assert.rejects(sampleRefs(fake(ROWS), 'bad;name', pair, { kind: 'rare' }), /batch/);
  await assert.rejects(sampleRefs(fake(ROWS), 'demo', { a: pair.a, b: pair.a }, { kind: 'rare' }), /different/);
  await assert.rejects(sampleRefs(fake(ROWS), 'demo', { a: { ...pair.a, value_rule: {} }, b: pair.b }, { kind: 'rare' }), /not supported/);
});
