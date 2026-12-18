// Row PP6 tests: delete-plan and DELETE routes, the data:delete permission and the audit rule. No database needed (fake owner pool).
// Run: node --test test/population-delete-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');
const { auth } = require('../security.js');
const { pure, can } = auth;

const quiet = { log() {}, warn() {}, error() {} };

// An owner pool that knows two batches of one group and records every statement.
function pool(seen = []) {
  const client = {
    async query(sql, params) {
      const t = sql.trim(); seen.push(t.split('\n')[0]);
      if (/^(BEGIN|COMMIT|ROLLBACK|DROP|DELETE|SELECT pg_advisory)/.test(t)) return { rows: [] };
      if (t.startsWith('INSERT INTO population_deleted')) return { rows: [{ id: 9, deleted_at: 't' }] };
      if (sql.includes("c.relkind = 'r' AND left(")) return { rows: [{ batch: 'demo_1' }, { batch: 'demo_2' }, { batch: 'emr' }] };
      if (sql.includes('relname = ANY')) return { rows: ['fhir_patient_demo_1', 'fhir_patient_demo_2'].filter((n) => params[0].includes(n)).map((name) => ({ name, kind: 'r' })) };
      if (sql.includes('FROM batch_summary')) return { rows: [{ n: 0 }] };
      return { rows: [{ n: 7 }] };
    },
    release() {}
  };
  return { seen, connect: async () => client, query: client.query };
}

async function withApp(p, fn, busy) {
  const app = createApp({ env: { AUTH_DISABLED: 'true' }, auditStore: { async init() {}, async append() {} }, getPool: () => p, logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  try { await fn(call); } finally { srv.close(); }
}

test('permission: only admin holds data:delete; the plan and the delete both need it', () => {
  assert.strictEqual(pure.requiredPermission('DELETE', '/api/populations/group:demo'), 'data:delete');
  assert.strictEqual(pure.requiredPermission('GET', '/api/populations/group:demo/delete-plan'), 'data:delete');
  assert.strictEqual(pure.requiredPermission('GET', '/api/populations/group:demo'), 'app:access');      // reading details is unchanged
  for (const role of ['reviewer', 'user']) assert.strictEqual(can({ role }, 'data:delete'), false, role);
  assert.strictEqual(can({ role: 'admin' }, 'data:delete'), true);
});

test('a wrong, missing or malformed confirm is a 400 before any SQL', async () => {
  const p = pool();
  await withApp(p, async (call) => {
    for (const body of [undefined, {}, { confirm: '' }, { confirm: 'group:other' }, { confirm: 'demo' }, { confirm: ['group:demo'] }]) {
      const r = await call('DELETE', '/api/populations/group:demo', body);
      assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_CONFIRM'], JSON.stringify(body));
    }
    assert.strictEqual((await call('DELETE', '/api/populations/demo', { confirm: 'demo' })).json.code, 'BAD_KEY');
    assert.strictEqual((await call('GET', '/api/populations/x%3B/delete-plan')).json.code, 'BAD_KEY');
  });
  assert.deepStrictEqual(p.seen, [], 'no statement ran');
});

test('the plan is a dry run; the reserved feed and unknown names are refused', async () => {
  const p = pool();
  await withApp(p, async (call) => {
    const r = await call('GET', '/api/populations/group:demo/delete-plan');
    assert.deepStrictEqual([r.status, r.json.success, r.json.batches], [200, true, ['demo_1', 'demo_2']]);
    assert.ok(!('tombstone' in r.json) && r.json.will_keep);
    assert.ok(p.seen.every((s) => /^SELECT/i.test(s)), 'only SELECT statements');
    assert.strictEqual((await call('GET', '/api/populations/batch:emr/delete-plan')).status, 403);
    assert.strictEqual((await call('GET', '/api/populations/batch:nope/delete-plan')).status, 404);
  });
});

test('delete needs a signed-in user: with the gate off there is none, so it is refused before SQL', async () => {
  const p = pool();
  await withApp(p, async (call) => {
    const r = await call('DELETE', '/api/populations/group:demo', { confirm: 'group:demo' });
    assert.deepStrictEqual([r.status, r.json.code], [403, 'NO_USER']);
  });
  assert.deepStrictEqual(p.seen, []);
});

test('the audit rule for the delete records the key, not the confirm text', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'security.js'), 'utf8');
  assert.ok(/'population\.delete', 'data'/.test(src) && /'population\.delete-plan', 'data'/.test(src));
  assert.ok(!/BODY_KEYS = \[[^\]]*confirm/.test(src), 'confirm is never a stored body key');
});
