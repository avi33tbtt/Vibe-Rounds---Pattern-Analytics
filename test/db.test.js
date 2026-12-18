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

// Row PJ10: statement timeout and pool size for the read-only pool only.
test('PJ10: the read-only pool gets the default timeout and size; the owner pool is left alone', () => {
  const sent = [];
  class Hook { constructor(o) { this.o = o; this.h = {}; this.hooks = []; } on(n, f) { if (n === 'connect') this.hooks.push(f); } }
  const r = makePools({ env: { DATABASE_URL: URL_RW, DATABASE_READONLY_URL: URL_RO }, Pool: Hook, logger: { warn() {}, error() {} } });
  assert.deepStrictEqual(r.limits, { statementTimeoutMs: 120000, readonlyPoolMax: 10 });
  assert.strictEqual(r.readonly.o.max, 10);
  assert.ok(!('max' in r.pool.o));
  for (const f of r.readonly.hooks) f({ query: (sql) => { sent.push(sql); return Promise.resolve(); } });
  assert.deepStrictEqual(sent, ['SET jit = off', 'SET statement_timeout = 120000']);
  const ownerSent = [];
  for (const f of r.pool.hooks) f({ query: (sql) => { ownerSent.push(sql); return Promise.resolve(); } });
  assert.deepStrictEqual(ownerSent, ['SET jit = off'], 'no statement timeout on the owner pool: imports may run long');
});

test('PJ10: env sets both; a bad value is ignored with a warning, never written into SQL', () => {
  class Hook { constructor(o) { this.o = o; this.hooks = []; } on(n, f) { if (n === 'connect') this.hooks.push(f); } }
  const build = (extra) => { const warnings = []; const r = makePools({ env: { DATABASE_URL: URL_RW, DATABASE_READONLY_URL: URL_RO, DB_JIT: 'on', ...extra }, Pool: Hook, logger: { warn: (m) => warnings.push(m), error() {} } }); return { r, warnings }; };
  const sqlOf = (r) => { const out = []; r.readonly.hooks.forEach((f) => f({ query: (s) => { out.push(s); return Promise.resolve(); } })); return out; };
  const ok = build({ DB_STATEMENT_TIMEOUT_MS: '30000', DB_READONLY_POOL_MAX: '4' });
  assert.deepStrictEqual([ok.r.readonly.o.max, sqlOf(ok.r), ok.warnings], [4, ['SET statement_timeout = 30000'], []]);
  for (const bad of ['0', '999', '3600001', '-5', '1.5', '1e3', 'abc', '120000; DROP TABLE users', '60 s']) {
    const b = build({ DB_STATEMENT_TIMEOUT_MS: bad, DB_READONLY_POOL_MAX: bad });
    assert.deepStrictEqual(b.r.limits, { statementTimeoutMs: 120000, readonlyPoolMax: 10 }, bad);
    assert.deepStrictEqual(sqlOf(b.r), ['SET statement_timeout = 120000'], bad);
    assert.strictEqual(b.warnings.length, 2, bad);
  }
});

test('PJ10: without a separate read-only role nothing is limited; a failed SET never stops the pool', () => {
  class Hook { constructor(o) { this.o = o; this.hooks = []; } on(n, f) { if (n === 'connect') this.hooks.push(f); } }
  const r = makePools({ env: { DATABASE_URL: URL_RW, REQUIRE_READONLY: 'false' }, Pool: Hook, logger: { warn() {}, error() {} } });
  assert.strictEqual(r.readonly, r.pool);
  assert.ok(!('max' in r.pool.o));
  const two = makePools({ env: { DATABASE_URL: URL_RW, DATABASE_READONLY_URL: URL_RO }, Pool: Hook, logger: { warn() {}, error() {} } });
  assert.doesNotThrow(() => two.readonly.hooks.forEach((f) => f({ query: () => Promise.reject(new Error('refused')) })));
});

test('PJ10: a timed-out query gets a short code and plain words, never the database message', () => {
  const { dbErrorInfo } = require('../db.js');
  const e = Object.assign(new Error('canceling statement due to statement timeout; patient p7 HbA1c 9.1'), { code: '57014' });
  const i = dbErrorInfo(e, 45000);
  assert.deepStrictEqual([i.code, i.status], ['QUERY_TIMEOUT', 504]);
  assert.match(i.text, /longer than 45 seconds/);
  assert.match(i.text, /DB_STATEMENT_TIMEOUT_MS/);
  assert.ok(!/p7|HbA1c/.test(i.text));
  assert.strictEqual(dbErrorInfo(Object.assign(new Error('canceling statement due to user request'), { code: '57014' })).code, 'QUERY_CANCELLED');
  assert.strictEqual(dbErrorInfo(Object.assign(new Error('boom'), { code: '23505' })), null);
  assert.strictEqual(dbErrorInfo(null), null);
});
