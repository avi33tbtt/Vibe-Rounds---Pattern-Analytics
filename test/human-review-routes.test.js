// Row F2 tests: POST /api/patterns/:id/human-review. No database needed (the append function is faked).
// Run: node --test test/human-review-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { register } = require('../human-review-routes');
const { auth } = require('../security.js');
const { pure, can } = auth;

const quiet = { log() {}, warn() {}, error() {} };

async function withApp({ user = { email: 'rev@example.org' }, append, pool = {} } = {}, fn) {
  const app = express();
  app.use((req, res, next) => { if (user) req.user = user; next(); });
  app.use((req, res, next) => { res.on('finish', () => { app.locals.audit = req.auditDetails; }); next(); });
  register(app, { getPool: () => pool, logger: quiet, append });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (path, body, raw) => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw !== undefined ? raw : JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  try { await fn(call, app); } finally { srv.close(); }
}

const ok = { version: 2, evidence_id: 5, decision: 'verified', limitations_ack: true, note: 'SECRET-NOTE' };

test('permission: patterns:review is needed; a plain user is refused, a reviewer and admin may', () => {
  assert.strictEqual(pure.requiredPermission('POST', '/api/patterns/PAT-000001/human-review'), 'patterns:review');
  assert.strictEqual(can({ role: 'user' }, 'patterns:review'), false);
  assert.strictEqual(can({ role: 'reviewer' }, 'patterns:review'), true);
  assert.strictEqual(can({ role: 'admin' }, 'patterns:review'), true);
});

test('a good decision is 201; the reviewer is the signed-in user; the path id is used; the audit details hold ids only', async () => {
  const seen = [];
  const append = async (pool, input, reviewer) => { seen.push({ input, reviewer }); return { id: '9', pattern_id: input.pattern_id, version: 2, evidence_id: '5', decision: 'verified', reviewer, created_at: 't' }; };
  await withApp({ append }, async (call, app) => {
    const r = await call('/api/patterns/PAT-000001/human-review', { ...ok, reviewer: 'someone-else' });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(r.json.review.reviewer, 'rev@example.org');
    assert.strictEqual(seen[0].input.pattern_id, 'PAT-000001');
    assert.strictEqual(seen[0].reviewer, 'rev@example.org');
    await new Promise((x) => setTimeout(x, 20));
    assert.deepStrictEqual(app.locals.audit, { pattern_id: 'PAT-000001', version: 2, evidence_id: '5', decision: 'verified', review_id: '9' });
    assert.ok(!JSON.stringify(app.locals.audit).includes('SECRET-NOTE'));
  });
});

test('no signed-in user is 403 and nothing is appended; a body pattern_id that differs is 400', async () => {
  let n = 0;
  const append = async () => { n++; return {}; };
  await withApp({ user: null, append }, async (call) => {
    assert.strictEqual((await call('/api/patterns/PAT-000001/human-review', ok)).json.code, 'NO_USER');
  });
  await withApp({ append }, async (call) => {
    const r = await call('/api/patterns/PAT-000001/human-review', { ...ok, pattern_id: 'PAT-000002' });
    assert.deepStrictEqual([r.status, r.json.code], [400, 'INVALID']);
    assert.strictEqual((await call('/api/patterns/PAT-000001/human-review', null, '[1]')).json.code, 'INVALID');
    assert.strictEqual((await call('/api/patterns/PAT-000001/human-review', null, '{bad')).json.code, 'BAD_JSON');
  });
  assert.strictEqual(n, 0);
});

test('errors from the append function map to 400, 404, 409 and 403; an unknown error is a 500 without its message', async () => {
  for (const [code, status] of [['invalid', 400], ['not_found', 404], ['stale', 409], ['second_reviewer', 403]]) {
    const append = async () => { const e = new Error('m ' + code); e.code = code; throw e; };
    await withApp({ append }, async (call) => {
      const r = await call('/api/patterns/PAT-000001/human-review', ok);
      assert.deepStrictEqual([r.status, r.json.code], [status, code.toUpperCase()]);
    });
  }
  const append = async () => { throw new Error('value PT-SECRET-3'); };
  await withApp({ append }, async (call) => {
    const r = await call('/api/patterns/PAT-000001/human-review', ok);
    assert.strictEqual(r.status, 500);
    assert.ok(!JSON.stringify(r.json).includes('PT-SECRET-3'));
  });
});

test('real validation runs before any SQL: a verify without the limitations tick is 400 and the pool is never used', async () => {
  const pool = { connect: async () => { throw new Error('pool used'); } };
  await withApp({ pool }, async (call) => {
    const r = await call('/api/patterns/PAT-000001/human-review', { version: 1, evidence_id: 1, decision: 'verified' });
    assert.deepStrictEqual([r.status, r.json.code], [400, 'INVALID']);
  });
});
