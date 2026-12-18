// Row N13 tests: units per numeric code in the lab_flags answer. Run: node --test test/lab-units.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { labScan, labFlags, labEntries, LOINC } = require('../cce-flags');
const { calculate } = require('../batch-summary');

const row = (code, unit, extra) => ({ system: LOINC, code, unit, value_num: '5', t: '2020-01-01', gender: 'male', birth_date: '1980-01-01', resource: {}, ...extra });
const many = (n, f) => Array.from({ length: n }, f);
const dbOf = (rows) => ({ queries: [], async query(sql) { this.queries.push(sql); return { rows }; } });

const GLUCOSE = '2951-2', HB = '718-7', BP = '8480-6';
const ROWS = [
  ...many(7, () => row(GLUCOSE, 'mmol/L')), ...many(2, () => row(GLUCOSE, 'mg/dL')), row(GLUCOSE, ' '), row(GLUCOSE, null),
  ...many(6, () => row(HB, 'g/dL')),
  ...many(5, () => row(BP, 'mm[Hg]', { resource: { category: [{ coding: [{ code: 'vital-signs' }] }] } })),
];

test('units come most used first; a count under 5 is "<5"; blank and missing units are not offered', async () => {
  const entries = labEntries(await labScan(dbOf(ROWS), 'demo'));
  const of = (c) => entries.find((e) => e.code === c);
  assert.deepStrictEqual(of(GLUCOSE).units, [{ unit: 'mmol/L', n: 7 }, { unit: 'mg/dL', n: '<5' }]);
  assert.deepStrictEqual(of(HB).units, [{ unit: 'g/dL', n: 6 }]);
});

test('a vital sign (no lab flag) still lists its units, with empty flags', async () => {
  const bp = labEntries(await labScan(dbOf(ROWS), 'demo')).find((e) => e.code === BP);
  assert.deepStrictEqual(bp.units, [{ unit: 'mm[Hg]', n: 5 }]);
  assert.deepStrictEqual([bp.flags, bp.range_sources], [{}, {}]);
});

test('labFlags is unchanged: lab codes only, flags and range sources, no units', async () => {
  const m = await labFlags(dbOf(ROWS), 'demo');
  assert.ok(m.has(`${LOINC}\n${GLUCOSE}`) && !m.has(`${LOINC}\n${BP}`));
  for (const v of m.values()) assert.deepStrictEqual(Object.keys(v).sort(), ['flags', 'range_sources']);
});

test('ties sort by name; a very long unit and more than 20 units are dropped; no patient or value data in an entry', async () => {
  const rows = [...many(3, () => row('X1', 'b')), ...many(3, () => row('X1', 'a')), row('X1', 'z'.repeat(41)),
    ...Array.from({ length: 25 }, (_, i) => row('X2', `u${String(i).padStart(2, '0')}`))];
  const entries = labEntries(await labScan(dbOf(rows), 'demo'));
  assert.deepStrictEqual(entries.find((e) => e.code === 'X1').units.map((u) => u.unit), ['a', 'b']);
  assert.strictEqual(entries.find((e) => e.code === 'X2').units.length, 20);
  assert.deepStrictEqual(Object.keys(entries[0]).sort(), ['code', 'flags', 'range_sources', 'resource', 'system', 'units']);
});

test('the stored lab_flags summary carries the units, counts only, one read, parameter-free SQL for a checked batch', async () => {
  const db = dbOf(ROWS);
  const { labs } = await calculate(db, 'demo', 'lab_flags');
  assert.deepStrictEqual(labs.find((e) => e.code === GLUCOSE).units[0], { unit: 'mmol/L', n: 7 });
  assert.strictEqual(db.queries.length, 1);
  assert.ok(!/patient_id|birth|gender/.test(JSON.stringify(labs)), 'no patient data in the summary');
  await assert.rejects(() => labScan(db, 'x;drop'), /Invalid batch/);
});
