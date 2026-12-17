// Row B1d tests: the import route with a stub database. Run: node --test test/import-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server.js');
const bundle = require('./fixtures/bundles/pt-dm2-a.json');

const quiet = { log() {}, warn() {}, error() {} };

async function boot(env = { IMPORT_PASSWORD: 'open sesame' }, { fail } = {}) {
  const sent = [];
  const pool = { async connect() { return { async query(sql) { sent.push(sql); if (fail && sql.includes(fail)) throw new Error('secret value'); return { rows: [] }; }, release() {} }; } };
  const auditStore = { async init() {}, async append() {} };   // keeps audit writes out of `sent`
  const srv = createApp({ env: { AUTH_DISABLED: 'true', ...env }, getPool: () => pool, auditStore, logger: quiet }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const post = async (body, password = 'open sesame') => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/import/fhir`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-import-password': password }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  return { sent, post, close: () => srv.close() };
}
const good = { batchId: 'Demo 1', attested: true, bundle };

test('locked without a password setting; a wrong password is refused and then locked out', async () => {
  const a = await boot({});
  try { assert.strictEqual((await a.post(good)).status, 503); } finally { a.close(); }
  const b = await boot();
  try {
    for (let i = 0; i < 10; i++) assert.strictEqual((await b.post(good, 'no')).status, 401);
    assert.strictEqual((await b.post(good)).status, 429);
    assert.strictEqual(b.sent.length, 0);
  } finally { b.close(); }
});

test('refusals reach no database: attestation, batch name, reserved name, body', async () => {
  const t = await boot();
  try {
    for (const [body, code] of [[{ ...good, attested: 'true' }, 'ATTESTATION_REQUIRED'], [{ ...good, batchId: '--' }, 'BAD_BATCH'], [{ ...good, batchId: 'EMR-1' }, 'BATCH_RESERVED'], [{ ...good, bundle: {} }, 'BAD_BUNDLE'], ['{', 'BAD_JSON']]) {
      assert.strictEqual((await t.post(body)).json.code, code);
    }
    assert.strictEqual(t.sent.length, 0);
  } finally { t.close(); }
});

test('a fixture is stored in one transaction and counted', async () => {
  const t = await boot();
  try {
    const r = await t.post(good);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.batchSuffix, 'demo_1');
    const stored = Object.entries(r.json.imported).filter(([k]) => k !== 'skipped').reduce((n, [, v]) => n + v, 0);
    assert.strictEqual(stored, bundle.entry.length);
    assert.strictEqual(t.sent[0], 'BEGIN');
    assert.strictEqual(t.sent.at(-1), 'COMMIT');
  } finally { t.close(); }
});

test('a failure rolls back and tells nothing about the data', async () => {
  const t = await boot(undefined, { fail: 'CREATE TABLE' });
  try {
    const r = await t.post(good);
    assert.strictEqual(r.status, 500);
    assert.ok(!JSON.stringify(r.json).includes('secret'));
    assert.strictEqual(t.sent.at(-1), 'ROLLBACK');
  } finally { t.close(); }
});
