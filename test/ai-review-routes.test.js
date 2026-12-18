// Row E2c tests: POST /api/patterns/:id/ai-preview. No database and no model (the pattern loader is faked, plus one test with a fake pool).
// Run: node --test test/ai-review-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { register } = require('../ai-review-routes');
const { createGate, hashRequest } = require('../ai-review-gate');
const { auth } = require('../security.js');
const { pure, can } = auth;

const quiet = { log() {}, warn() {}, error() {} };
const S = 'http://snomed.info/sct';
const PATTERN = {
  id: 'PAT-000001', kind: 'sequence', current_version: 2,
  versions: [{ version: 1, title: 'old', definition: { steps: [{ system: S, code: '111' }], window: 1 } }, { version: 2, title: 'A then B', definition: { steps: [{ system: S, code: '44054006' }, { system: S, code: '709044004' }], window: 365 } }],
  evidence: [{ id: '3', version: 2, stats: { n: 10 }, stat_status: 'ok' }, { id: '4', version: 2, stats: { n: 42, limitations: ['small sample'] }, stat_status: 'ok', missingness: { a: 0.1 }, time_summary: null, sample_refs: ['Patient/1'] }, { id: '9', version: 1, stats: { n: 5 }, stat_status: 'ok' }]
};

async function withApp({ user = { email: 'rev@example.org' }, env = { LLM_PATTERN_REVIEW_ENABLED: 'true' }, get = async () => PATTERN, pool = {}, gate = createGate({ env }) } = {}, fn) {
  const app = express();
  app.use((req, res, next) => { if (user) req.user = user; next(); });
  app.use((req, res, next) => { res.on('finish', () => { app.locals.audit = req.auditDetails; }); next(); });
  register(app, { getPool: () => pool, logger: quiet, gate, get });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (path, body, { cookie = 'vr_session=tok1', raw } = {}) => {
    const headers = { 'content-type': 'application/json' };
    if (cookie) headers.cookie = cookie;
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${path}`, { method: 'POST', headers, body: raw !== undefined ? raw : JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  try { await fn(call, app, gate); } finally { srv.close(); }
}

const URL = '/api/patterns/PAT-000001/ai-preview';

test('permission: patterns:ai-review is needed; a plain user is refused, a reviewer and admin may', () => {
  assert.strictEqual(pure.requiredPermission('POST', URL), 'patterns:ai-review');
  assert.strictEqual(can({ role: 'user' }, 'patterns:ai-review'), false);
  assert.strictEqual(can({ role: 'reviewer' }, 'patterns:ai-review'), true);
  assert.strictEqual(can({ role: 'admin' }, 'patterns:ai-review'), true);
});

test('with the switch off the route refuses, even with the disclaimer accepted', async () => {
  await withApp({ env: {} }, async (call) => {
    const r = await call(URL, { accept_disclaimer: 'PDISC-1' });
    assert.strictEqual(r.status, 403); assert.strictEqual(r.json.code, 'DISABLED');
  });
});

test('without the disclaimer acceptance it is refused; with it, the preview is returned and the acceptance stays for the session', async () => {
  await withApp({}, async (call) => {
    assert.strictEqual((await call(URL, {})).json.code, 'CONSENT');
    assert.strictEqual((await call(URL, { accept_disclaimer: 'PDISC-0' })).status, 403);
    const ok = await call(URL, { accept_disclaimer: 'PDISC-1' });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual((await call(URL, undefined, { raw: '' })).status, 200);                      // same session: no need to send it again
    assert.strictEqual((await call(URL, {}, { cookie: 'vr_session=tok2' })).json.code, 'CONSENT');   // another session
  });
});

test('the request is built from the CURRENT version and its LATEST run; the hash is stored for this session; audit holds ids and the hash only', async () => {
  await withApp({}, async (call, app, gate) => {
    const r = await call(URL, { accept_disclaimer: 'PDISC-1' });
    const j = r.json;
    assert.deepStrictEqual(j.binding, { pattern_id: 'PAT-000001', version: 2, evidence_id: '4' });
    assert.strictEqual(j.request.input.pattern.version, 2);
    assert.strictEqual(j.request.input.pattern.title, 'A then B');
    assert.strictEqual(j.request.input.evidence.stats.n, 42);
    assert.deepStrictEqual(j.request.input.limitations, ['small sample']);
    assert.ok(!JSON.stringify(j.request).includes('Patient/1'), 'sample_refs are never sent');
    assert.ok(j.schema && j.request.instructions && j.disclaimer.version === 'PDISC-1' && /advisory/.test(j.disclaimer.text));
    assert.strictEqual(j.preview_hash, hashRequest(j.request));
    assert.strictEqual(gate.size(), 1);
    const key = pure.sha256hex('tok1');
    assert.deepStrictEqual(gate.takePreview(key, j.preview_hash, j.binding), { preview_hash: j.preview_hash, ...j.binding });
    assert.deepStrictEqual(app.locals.audit, { pattern_id: 'PAT-000001', version: 2, evidence_id: '4', preview_hash: j.preview_hash });
  });
});

test('errors: no user, no session cookie, unknown pattern, no evidence, bad body, no database', async () => {
  await withApp({ user: null }, async (call) => assert.strictEqual((await call(URL, { accept_disclaimer: 'PDISC-1' })).json.code, 'NO_USER'));
  await withApp({}, async (call) => {
    assert.strictEqual((await call(URL, { accept_disclaimer: 'PDISC-1' }, { cookie: null })).json.code, 'NO_SESSION');
    assert.strictEqual((await call(URL, undefined, { raw: '{bad' })).json.code, 'BAD_JSON');
    assert.strictEqual((await call(URL, [])).status, 400);
    assert.strictEqual((await call(URL, { pad: 'x'.repeat(5000) })).status, 413);
  });
  await withApp({ get: async () => null }, async (call) => assert.strictEqual((await call(URL, { accept_disclaimer: 'PDISC-1' })).status, 404));
  await withApp({ get: async () => ({ ...PATTERN, evidence: [] }) }, async (call, app, gate) => {
    const r = await call(URL, { accept_disclaimer: 'PDISC-1' });
    assert.deepStrictEqual([r.status, r.json.code], [409, 'NO_EVIDENCE']); assert.strictEqual(gate.size(), 0);
  });
  await withApp({ pool: null }, async (call) => assert.strictEqual((await call(URL, { accept_disclaimer: 'PDISC-1' })).status, 503));
});

test('a failure inside is a 500 with a fixed message that does not echo the error', async () => {
  await withApp({ get: async () => { throw new Error('secret value 123'); } }, async (call) => {
    const r = await call(URL, { accept_disclaimer: 'PDISC-1' });
    assert.strictEqual(r.status, 500); assert.ok(!JSON.stringify(r.json).includes('secret'));
  });
});

test('works with the real registry loader on a fake pool (shape of getPattern)', async () => {
  const pool = { query: async (q) => {
    if (q.includes('FROM pa_pattern WHERE')) return { rows: [{ id: 'PAT-000001', kind: 'sequence', created_at: 't', created_by: 'avi', current_version: 2 }] };
    if (q.includes('FROM pa_pattern_version')) return { rows: PATTERN.versions };
    return { rows: PATTERN.evidence };
  } };
  await withApp({ get: undefined, pool }, async (call) => {
    const r = await call(URL, { accept_disclaimer: 'PDISC-1' });
    assert.strictEqual(r.status, 200); assert.strictEqual(r.json.binding.evidence_id, '4');
  });
});
