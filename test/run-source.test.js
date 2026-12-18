// Row C12a tests: makeRunSource binds the read-only pool to the runner's source. Fake pool for the SQL checks; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/run-source.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { makeRunSource } = require('../run-source');
const { LIMIT } = require('../elements-routes');
const { runAssociation, runSequence, readRunParams } = require('../run');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP run-source PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');
const el = (code, system = 'S') => ({ system, code });

function fake(rowsFor) {
  const calls = [];
  return { calls, query: async (text, values) => { calls.push({ text, values }); return { rows: rowsFor(text, values) }; } };
}
const COUNTS = [{ n: 10, both: 2, a_only: 3, b_only: 1, neither: 4 }];
const SEQ = [{ n: 10, both_present: 5, a_then_b: 3, b_then_a: 1, same_day: 1, neither: 0, no_time: 0, kind_mismatch: 0, too_coarse: 0 }];
const TEMP = [{ n_patients: 10, n_pairs: 6, only_pre: 1, only_post: 1, neither: 2, up: 4, down: 1, unchanged: 1, median_change: 0.5, q1: 0.1, q3: 0.9 }];
const RATE = [{ n_patients: 10, no_anchor: 2, exposed: 8, usable: 8, events_pre: 3, events_post: 9, at_anchor_events: 0, up: 5, down: 1, tied: 2 }];

test('dictionary: one SELECT on the batch view, no values, cut at LIMIT (the extra row the query reads is dropped)', async () => {
  const db = fake(() => Array.from({ length: LIMIT + 1 }, (_, i) => ({ code: `c${i}`, patients: LIMIT - i })));
  const rows = await makeRunSource(db, 'demo').dictionary();
  assert.deepStrictEqual([rows.length, db.calls.length, db.calls[0].text.includes('FROM cce_demo'), db.calls[0].values], [LIMIT, 1, true, []]);
  assert.ok(!/INSERT|UPDATE|DELETE/i.test(db.calls[0].text));
});

test('pairCounts: one parameterised SELECT with the four codes as values; the answer is checked (a bad row is refused)', async () => {
  const db = fake(() => COUNTS), src = makeRunSource(db, 'demo');
  assert.deepStrictEqual(await src.pairCounts({ a: el('a'), b: el('b') }), COUNTS[0]);
  assert.deepStrictEqual([db.calls.length, db.calls[0].values], [1, ['S', 'a', 'S', 'b']]);
  assert.ok(!db.calls[0].text.includes("'a'") && !db.calls[0].text.includes("'b'"), 'codes travel as values only');
  await assert.rejects(makeRunSource(fake(() => [{ ...COUNTS[0], neither: 3 }]), 'demo').pairCounts({ a: el('a'), b: el('b') }), /add up/);
  await assert.rejects(src.pairCounts({ a: { ...el('a'), value_rule: {} }, b: el('b') }), /not supported/);
});

test('seqCounts: the window travels as a value; the order classes are checked to add up', async () => {
  const db = fake(() => SEQ), src = makeRunSource(db, 'demo');
  const r = await src.seqCounts({ a: el('a'), b: el('b') }, { window_days: 365 });
  assert.deepStrictEqual([r.both_present, r.a_then_b, db.calls[0].values.includes(365)], [5, 3, true]);
  await assert.rejects(src.seqCounts({ a: el('a'), b: el('b') }, {}), /window_days/);
  await assert.rejects(makeRunSource(fake(() => [{ ...SEQ[0], neither: 2 }]), 'demo').seqCounts({ a: el('a'), b: el('b') }, { window_days: 30 }), /add up/);
});

test('temporal and rates: the aggregate row is handed on for the runner to check again; no patient, date or value column in the answer', async () => {
  const t = fake(() => TEMP), r = fake(() => RATE);
  const row = await makeRunSource(t, 'demo').temporal(el('a'), el('l'), { window_days: 365, unit: 'mg/dL' });
  assert.deepStrictEqual([row.n_pairs, row.median_change, t.calls.length], [6, 0.5, 1]);
  const rr = await makeRunSource(r, 'demo').rates(el('a'), el('e'), { window_days: 365 });
  assert.deepStrictEqual([rr.usable, rr.events_post, r.calls.length], [8, 9, 1]);
  for (const c of [...t.calls, ...r.calls]) assert.ok(Array.isArray(c.values) && /^\s*(SELECT|WITH)/i.test(c.text) && !/INSERT|UPDATE|DELETE|DROP/i.test(c.text));
  await assert.rejects(makeRunSource(t, 'demo').temporal(el('a'), el('l'), { window_days: 365 }), /unit/);
});

test('a batch id that is not a name is refused (it is part of the table name), and so is a pool without query', () => {
  for (const b of ['x;drop table y', '', 'a b', undefined, "d'emo"]) assert.throws(() => makeRunSource(fake(() => []), b), /Invalid batch id/);
  assert.throws(() => makeRunSource(null, 'demo'), /pool/);
});

test('the runner works through the source: runAssociation and runSequence on a fake pool give counts-only results, one statement per pair', async () => {
  const db = fake((text) => (text.includes('GROUP BY resource') ? [{ system: 'S', code: 'a', display: '', count: 60, patients: 30 }, { system: 'S', code: 'b', display: '', count: 50, patients: 25 }] : text.includes('a_then_b') || text.includes('both_present') ? [{ n: 100, both_present: 40, a_then_b: 30, b_then_a: 6, same_day: 2, neither: 2, no_time: 0, kind_mismatch: 0, too_coarse: 0 }] : [{ n: 100, both: 20, a_only: 10, b_only: 5, neither: 65 }]));
  const src = makeRunSource(db, 'demo'), P = readRunParams(['association', 'sequence'], {}).params;
  const a = await runAssociation(src, P.association), q = await runSequence(src, P.sequence);
  assert.deepStrictEqual([a.items.length, a.tests, q.items.length, q.tests], [1, 1, 1, 1]);
  assert.strictEqual(db.calls.filter((c) => !c.text.includes('GROUP BY resource')).length, 2);   // one count statement per pair and kind
});

test('PostgreSQL: the planted bundle in a cce view, counted through the source, equals the counts built in memory', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const { ddlFor, FHIR_TABLES, ORG_TABLE } = require('../fhir-tables');
  const { DEFS, mapResource, safeJson } = require('../fhir-map');
  const { viewSql } = require('../cce');
  const dir = path.join(__dirname, 'fixtures', 'planted');
  const bundle = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8')), X = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  const batch = `c12a_${process.pid}`, db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    for (const { resource: r } of bundle.entry) {
      const m = mapResource(r, r.id, safeJson(r), batch);
      if (!m) continue;
      const d = DEFS[m[0]];
      await db.query(`INSERT INTO ${d.tbl}_${batch} (${d.cols.join(', ')}) VALUES (${m[1].map((_, i) => `$${i + 1}`).join(', ')})`, m[1]);
    }
    await db.query(viewSql(batch));
    const src = makeRunSource(db, batch), dict = await src.dictionary();
    assert.ok(dict.length >= 9);
    const dm2 = X.codes.dm2, lo = { system: 'http://loinc.org', code: X.association_dm2_hba1c.loinc };
    const t = X.association_dm2_hba1c.table;
    assert.deepStrictEqual(await src.pairCounts({ a: dm2, b: lo }), { n: X.patients, both: t.a_and_b, a_only: t.a_only, b_only: t.b_only, neither: t.neither });
    const o = X.order_obesity_before_htn, s = await src.seqCounts({ a: X.codes.obesity, b: X.codes.htn }, { window_days: 3650 });
    assert.deepStrictEqual([s.both_present, s.a_then_b + s.b_then_a], [o.both, o.both]);
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    for (const t of [...FHIR_TABLES.map((x) => x.tbl), ORG_TABLE]) await db.query(`DROP TABLE IF EXISTS ${t}_${batch}`);
    await db.end();
  }
});
