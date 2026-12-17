// Row M3 tests (acceptance): a repeated import counts once. Needs SMOKE_DATABASE_URL (throwaway database).
// Run: node --test test/cce-events.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');
const { eventsSql } = require('../cce-events');

const url = process.env.SMOKE_DATABASE_URL;
const quiet = { log() {}, warn() {}, error() {} };
const code = (c) => ({ coding: [{ system: 'urn:test', code: c }] });
const obs = (over) => ({ resourceType: 'Observation', subject: { reference: 'Patient/p1' }, code: code('a'), effectiveDateTime: '2020-01-02', valueQuantity: { value: 7, unit: '%' }, ...over });

// no ids, so each import stores new copies
const bundle = [
  obs(), obs({ valueQuantity: { value: 8, unit: '%' } }),
  obs({ code: code('t'), valueQuantity: undefined, valueString: 'positive' }),
  obs({ code: code('t'), valueQuantity: undefined, valueString: 'negative' }),
  obs({ code: code('u'), effectiveDateTime: undefined }),
  { resourceType: 'DiagnosticReport', subject: { reference: 'Patient/p1' }, code: code('a'), effectiveDateTime: '2020-01-02' }
];

test('a repeated import counts once, keeps every original, and never merges unknown or different results', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const batch = `eventtest${process.pid}`;
  const db = new Pool({ connectionString: url });
  const app = createApp({ env: { AUTH_DISABLED: 'true', IMPORT_PASSWORD: 'pw' }, getPool: () => db, auditStore: { async init() {}, async append() {} }, logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/import/fhir`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-import-password': 'pw' }, body: JSON.stringify({ batchId: batch, attested: true, bundle }) });
      assert.strictEqual(r.status, 200);
    }
    assert.strictEqual((await db.query(`SELECT count(*)::int AS n FROM cce_${batch}`)).rows[0].n, 10);
    const rows = (await db.query(eventsSql(batch))).rows;
    const counts = (c) => rows.filter((r) => r.code === c).map((r) => Number(r.copies)).sort();
    assert.deepStrictEqual(counts('a'), [2, 2]);     // 7 % and 8 %
    assert.deepStrictEqual(counts('t'), [2, 2]);     // positive and negative
    assert.deepStrictEqual(counts('u'), [1, 1]);     // no time: not provably the same
    assert.strictEqual(rows.length, 6);
    assert.strictEqual(new Set(rows.flatMap((r) => r.source_refs)).size, 10);
  } finally {
    srv.close();
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%\\_${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});
