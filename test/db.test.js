// Row A5a tests: pools and REQUIRE_READONLY, with a stub Pool (no database). Run: node --test test/db.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makePools, sslOption } = require('../db.js');

class Stub { constructor(o) { this.o = o; this.events = []; } on(n) { this.events.push(n); } }
const URL_RW = 'postgres://app:pw@localhost:5432/pa', URL_RO = 'postgres://ro:pw2@localhost:5432/pa';
const make = (env) => { const warnings = []; const r = makePools({ env, Pool: Stub, logger: { warn: (m) => warnings.push(m), error() {} } }); return { ...r, warnings }; };

test('two logins give two pools, each with an error handler', () => {
  const r = make({ DATABASE_URL: URL_RW, DATABASE_READONLY_URL: URL_RO });
  assert.ok(r.isolated && r.required);
  assert.strictEqual(r.pool.o.connectionString, URL_RW);
  assert.strictEqual(r.readonly.o.connectionString, URL_RO);
  assert.deepStrictEqual([r.pool.events, r.readonly.events], [['error', 'connect'], ['error', 'connect']]);
});

test('fails closed unless REQUIRE_READONLY is exactly false', () => {
  for (const flag of [undefined, '', 'true', 'no', '0', 'flase']) {
    assert.throws(() => make({ DATABASE_URL: URL_RW, REQUIRE_READONLY: flag }), /REQUIRE_READONLY is on/, String(flag));
  }
  const same = 'postgresql://app:other@LOCALHOST/pa?sslmode=disable';
  assert.throws(() => make({ DATABASE_URL: URL_RW, DATABASE_READONLY_URL: same }), /same login/);
  const r = make({ DATABASE_URL: URL_RW, REQUIRE_READONLY: 'false' });
  assert.ok(!r.isolated && r.readonly === r.pool && r.warnings.length === 1);
});

test('no DATABASE_URL is an error; TLS checks the certificate by default', () => {
  assert.throws(() => make({ REQUIRE_READONLY: 'false' }), /DATABASE_URL/);
  assert.strictEqual(sslOption(URL_RW, {}), false);
  assert.deepStrictEqual(sslOption('postgres://u@x.render.com/d', {}), { rejectUnauthorized: true });
  assert.deepStrictEqual(sslOption(URL_RW, { DB_SSL: 'true', DB_SSL_INSECURE: 'true' }), { rejectUnauthorized: false });
});

test('JIT is switched off on every new connection unless DB_JIT=on', () => {
  const sent = [];
  class Hook { constructor() { this.h = {}; } on(n, f) { this.h[n] = f; } }
  const connect = (env) => { const r = makePools({ env: { DATABASE_URL: URL_RW, REQUIRE_READONLY: 'false', ...env }, Pool: Hook, logger: { warn() {}, error() {} } }); return r.pool.h.connect; };
  const on = connect({});
  on({ query: (sql) => { sent.push(sql); return Promise.resolve(); } });
  assert.deepStrictEqual(sent, ['SET jit = off']);
  assert.doesNotThrow(() => on({ query: () => Promise.reject(new Error('no such setting')) }), 'a failed SET never stops the pool');
  assert.strictEqual(connect({ DB_JIT: 'on' }), undefined);
});
