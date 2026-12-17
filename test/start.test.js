// Row A5d tests: start-up order and failure, with stub pool and in-memory stores. Run: node --test test/start.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('../server.js');

const ENV = { DATABASE_URL: 'postgres://app:x@h/pa', REQUIRE_READONLY: 'false', PORT: '0', ADMIN_EMAIL: 'admin@example.org', ADMIN_PASSWORD: 'a very long password' };
const quiet = { log() {}, warn() {}, error() {} };

function setup({ failSchema = false } = {}) {
  const calls = [], users = [];
  let ended = 0;
  class Pool {
    async connect() { return { async query(sql) { if (sql === 'BEGIN') { calls.push('schema'); if (failSchema) throw new Error('boom'); } return { rows: [] }; }, release() {} }; }
    async end() { ended++; }
  }
  const auditStore = { async init() { calls.push('audit'); }, async append() {} };
  const authStore = { async init() { calls.push('auth'); }, async purgeExpired() {}, async countUsers() { return users.length; }, async findByEmail() { return null; }, async createUser(u) { users.push(u); return 1; } };
  return { calls, users, ended: () => ended, args: { Pool, auditStore, authStore, logger: quiet } };
}

test('schema, then audit and sign-in tables and the first admin, then listen', async () => {
  const s = setup();
  const srv = await start({ env: { ...ENV }, ...s.args });
  try {
    assert.deepStrictEqual(s.calls, ['schema', 'audit', 'auth']);
    assert.strictEqual(s.users[0].role, 'admin');
    assert.strictEqual((await fetch(`http://127.0.0.1:${srv.address().port}/health`)).status, 200);
  } finally { srv.close(); }
});

test('a failed step or missing read-only role stops the start and closes the pool', async () => {
  const s = setup({ failSchema: true });
  await assert.rejects(start({ env: { ...ENV }, ...s.args }), /boom/);
  assert.strictEqual(s.ended(), 1);
  await assert.rejects(start({ env: { ...ENV, REQUIRE_READONLY: 'true' }, ...setup().args }), /REQUIRE_READONLY/);
});
