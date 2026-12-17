// Row B2d tests: sending the parts of a file, losing one, and retrying it. Run: node --test test/import-retry.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server.js');
const ic = require('../import-client');
const bundle = require('./fixtures/bundles/pt-dm2htn-c.json');

const quiet = { log() {}, warn() {}, error() {} };

async function boot() {
  const sent = [];
  const state = { failNext: false };
  const pool = { async connect() { return { async query(sql) {
    sent.push(sql);
    if (state.failNext && sql.includes('CREATE TABLE')) { state.failNext = false; throw new Error('secret value'); }
    return { rows: [] };
  }, release() {} }; } };
  const auditStore = { async init() {}, async append() {} };
  const srv = createApp({ env: { AUTH_DISABLED: 'true', IMPORT_PASSWORD: 'pw' }, getPool: () => pool, auditStore, logger: quiet }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const post = async (body) => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/import/fhir`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-import-password': 'pw' }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  return { sent, state, post, close: () => srv.close() };
}

const parts = ic.chunk(ic.resourcesOf(bundle), 'retry', 1500 / 0.9).filter((c) => !c.tooLarge);
const stored = (j) => Object.entries(j.imported).filter(([k]) => k !== 'skipped').reduce((n, [, v]) => n + v, 0);

test('the fixture splits into several parts', () => {
  assert.ok(parts.length >= 3, `parts: ${parts.length}`);
});

test('a lost part is rolled back, retried alone, and the total equals a clean run', async () => {
  const clean = await boot();
  let cleanTotal = 0;
  try { for (const p of parts) cleanTotal += stored((await clean.post({ batchId: 'retry', attested: true, bundle: p.resources })).json); } finally { clean.close(); }

  const t = await boot();
  try {
    let total = 0; const failed = [];
    for (const [i, p] of parts.entries()) {
      t.state.failNext = i === 1;
      const r = await t.post({ batchId: 'retry', attested: true, bundle: p.resources });
      if (r.json.success) total += stored(r.json); else { failed.push(p); assert.strictEqual(r.json.code, 'IMPORT_FAILED'); assert.ok(!JSON.stringify(r.json).includes('secret')); }
    }
    assert.strictEqual(failed.length, 1);
    assert.strictEqual(t.sent.filter((s) => s === 'ROLLBACK').length, 1);
    for (const p of failed) total += stored((await t.post({ batchId: 'retry', attested: true, bundle: p.resources })).json);
    assert.strictEqual(total, cleanTotal);
    assert.strictEqual(t.sent.filter((s) => s === 'COMMIT').length, parts.length);
  } finally { t.close(); }
});

test('sending a part again cannot create duplicates: every insert is an upsert on the resource id', async () => {
  const t = await boot();
  try {
    await t.post({ batchId: 'retry', attested: true, bundle: parts[0].resources });
    await t.post({ batchId: 'retry', attested: true, bundle: parts[0].resources });
    const inserts = t.sent.filter((s) => s.startsWith('INSERT'));
    assert.ok(inserts.length >= 2);
    inserts.forEach((s) => assert.match(s, /ON CONFLICT \(fhir_resource_id\) DO UPDATE/));
  } finally { t.close(); }
});
