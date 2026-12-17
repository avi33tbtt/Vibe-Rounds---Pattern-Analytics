// Row B11 tests: an import creates or refreshes cce_<batch>. The PostgreSQL one needs SMOKE_DATABASE_URL (a throwaway
// database). Run: node --test test/cce-import.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server.js');
const { FHIR_TABLES, ORG_TABLE } = require('../fhir-tables');
const bundle = require('./fixtures/bundles/pt-htn-b.json');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP cce-import: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');
const quiet = { log() {}, warn() {}, error() {} };

async function boot(pool) {
  const auditStore = { async init() {}, async append() {} };
  const srv = createApp({ env: { AUTH_DISABLED: 'true', IMPORT_PASSWORD: 'pw' }, getPool: () => pool, auditStore, logger: quiet }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const post = async (body) => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/import/fhir`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-import-password': 'pw' }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  return { post, close: () => srv.close() };
}

test('the view is made inside the import transaction; if it fails, nothing is stored', async () => {
  for (const fail of [false, true]) {
    const sent = [];
    const app = await boot({ async connect() { return { async query(sql) { sent.push(sql); if (fail && sql.includes('CREATE OR REPLACE VIEW')) throw new Error('x'); return { rows: [] }; }, release() {} }; } });
    try {
      assert.strictEqual((await app.post({ batchId: 'v1', attested: true, bundle })).status, fail ? 500 : 200);
      assert.ok(sent.at(-2).startsWith('CREATE OR REPLACE VIEW cce_v1 AS'));
      assert.strictEqual(sent.at(-1), fail ? 'ROLLBACK' : 'COMMIT');
    } finally { app.close(); }
  }
});

test('on PostgreSQL the view exists after an import and follows a second one', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const batch = `cceimp_${process.pid}`;
  const pool = new Pool({ connectionString: url });
  const app = await boot(pool);
  const count = async () => (await pool.query(`SELECT count(*)::int AS n FROM cce_${batch}`)).rows[0].n;
  try {
    assert.strictEqual((await app.post({ batchId: batch, attested: true, bundle })).status, 200);
    const first = await count();
    assert.ok(first > 0);
    assert.strictEqual((await app.post({ batchId: batch, attested: true, bundle })).status, 200);
    assert.strictEqual(await count(), first);   // same resources again: no extra rows
    const extra = { resourceType: 'Condition', id: 'b11-extra', subject: { reference: 'Patient/pt-htn-b' } };
    assert.strictEqual((await app.post({ batchId: batch, attested: true, bundle: extra })).status, 200);
    assert.strictEqual(await count(), first + 1);
  } finally {
    app.close();
    await pool.query(`DROP VIEW IF EXISTS cce_${batch}`);
    for (const t of [...FHIR_TABLES.map((x) => x.tbl), ORG_TABLE]) await pool.query(`DROP TABLE IF EXISTS ${t}_${batch}`);
    await pool.end();
  }
});
