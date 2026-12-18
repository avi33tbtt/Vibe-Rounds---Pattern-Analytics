// Row E2d tests: POST /api/patterns/:id/ai-result. No database and no model: the loader and the append function are faked and the "model reply" is a fixture.
// Run: node --test test/ai-review-result.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { register } = require('../ai-review-routes');
const { createGate } = require('../ai-review-gate');

const quiet = { log() {}, warn() {}, error() {} };
const S = 'http://snomed.info/sct';
const mkPattern = (n = 42) => ({
  id: 'PAT-000001', kind: 'sequence', current_version: 2,
  versions: [{ version: 2, title: 'A then B', definition: { steps: [{ system: S, code: '44054006' }, { system: S, code: '709044004' }], window: 365 } }],
  evidence: [{ id: '4', version: 2, stats: { n }, stat_status: 'ok' }]
});
const GOOD = { plausibility: 'plausible', terminology_check: { result: 'yes', notes: 'Codes 44054006 and 709044004 match.' }, interpretation: 'B follows A in 42 patients; this shows order only.', possible_confounders: ['age'], contradicting_considerations: [], literature_comparison: 'My recollection; not verified citations.', suggested_followups: ['stratify by age'] };

async function withApp({ env = { LLM_PATTERN_REVIEW_ENABLED: 'true' }, pattern = { p: mkPattern() }, append, pool = {} } = {}, fn) {
  const rows = [];
  const fake = append || (async (pl, row, who) => { rows.push({ row, who }); return { id: '7', pattern_id: row.pattern_id, version: row.version, evidence_id: row.evidence_id, status: row.status, plausibility: row.output ? row.output.plausibility : null, model: row.model, created_at: 't' }; });
  const gate = createGate({ env });
  const app = express();
  app.use((req, res, next) => { req.user = { email: 'rev@example.org' }; next(); });
  app.use((req, res, next) => { res.on('finish', () => { app.locals.audit = req.auditDetails; }); next(); });
  register(app, { getPool: () => pool, logger: quiet, gate, get: async () => pattern.p, append: fake });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (path, body, cookie = 'vr_session=tok1') => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    return { status: r.status, json: await r.json() };
  };
  const preview = async (cookie) => (await call('/api/patterns/PAT-000001/ai-preview', { accept_disclaimer: 'PDISC-1' }, cookie)).json;
  try { await fn({ call, preview, rows, app, gate, pattern }); } finally { srv.close(); }
}
const RES = '/api/patterns/PAT-000001/ai-result';

test('a good reply is stored as an ok row with plausibility, the user, the model and the hash; audit holds ids and status only', async () => {
  await withApp({}, async ({ call, preview, rows, app }) => {
    const pv = await preview();
    const r = await call(RES, { preview_hash: pv.preview_hash, model: ' test-model ', reply: JSON.stringify(GOOD) });
    assert.strictEqual(r.status, 201);
    assert.deepStrictEqual([r.json.ok, r.json.errors, r.json.flags], [true, [], []]);
    assert.strictEqual(rows.length, 1);
    const { row, who } = rows[0];
    assert.deepStrictEqual([who, row.status, row.model, row.prompt_version, row.preview_hash, row.pattern_id, row.version, row.evidence_id], ['rev@example.org', 'ok', 'test-model', 'PAR-1', pv.preview_hash, 'PAT-000001', 2, '4']);
    assert.deepStrictEqual(row.output, GOOD);
    assert.deepStrictEqual(app.locals.audit, { pattern_id: 'PAT-000001', version: 2, evidence_id: '4', status: 'ok', plausibility: 'plausible', review_id: '7' });
    assert.ok(!JSON.stringify(app.locals.audit).includes('B follows A'));
  });
});

test('a bad reply (not JSON, wrong shape, a code that is not in the input) is an ERROR row with the reasons, never a pass', async () => {
  for (const [reply, re] of [['I think it is fine.', /not valid JSON/], [{ ...GOOD, extra: 1 }, /unknown key/], [{ ...GOOD, interpretation: 'Code 99999999 is relevant.' }, /not in the input/]]) {
    await withApp({}, async ({ call, preview, rows }) => {
      const pv = await preview();
      const r = await call(RES, { preview_hash: pv.preview_hash, model: 'm', reply });
      assert.strictEqual(r.status, 201); assert.strictEqual(r.json.ok, false); assert.match(r.json.errors.join(' '), re);
      assert.strictEqual(rows[0].row.status, 'error'); assert.strictEqual(rows[0].row.output, undefined); assert.match(rows[0].row.error, re);
    });
  }
});

test('causal wording is stored with the ok row as a flag and returned', async () => {
  await withApp({}, async ({ call, preview, rows }) => {
    const pv = await preview();
    const r = await call(RES, { preview_hash: pv.preview_hash, model: 'm', reply: { ...GOOD, interpretation: 'A causes B.' } });
    assert.strictEqual(r.json.ok, true); assert.strictEqual(r.json.flags[0].type, 'causal');
    assert.strictEqual(rows[0].row.flags[0].type, 'causal');
  });
});

test('a result needs a preview made by this session: no hash, a made-up hash, another session, a replay and a changed pattern are all refused and write nothing', async () => {
  await withApp({}, async ({ call, preview, rows, pattern }) => {
    const pv = await preview();
    const body = (h) => ({ preview_hash: h, model: 'm', reply: GOOD });
    assert.strictEqual((await call(RES, { model: 'm', reply: GOOD })).status, 400);
    assert.deepStrictEqual((await call(RES, body('f'.repeat(64)))).json.code, 'NO_PREVIEW');
    assert.strictEqual((await call(RES, body(pv.preview_hash), 'vr_session=tok2')).json.code, 'NO_PREVIEW');
    assert.strictEqual((await call(RES, body(pv.preview_hash))).status, 201);
    assert.strictEqual((await call(RES, body(pv.preview_hash))).json.code, 'NO_PREVIEW');           // single use
    const pv2 = await preview(); pattern.p = mkPattern(43);                                         // the evidence changed after the preview
    assert.strictEqual((await call(RES, body(pv2.preview_hash))).json.code, 'NO_PREVIEW');
    assert.strictEqual(rows.length, 1);
  });
});

test('with the switch off the result is refused; bad bodies are 400; a stale append is 409; a failure is a 500 that does not echo the error', async () => {
  await withApp({ env: {} }, async ({ call }) => assert.strictEqual((await call(RES, { preview_hash: 'a'.repeat(64), model: 'm', reply: GOOD })).json.code, 'DISABLED'));
  await withApp({}, async ({ call, preview }) => {
    const pv = await preview();
    for (const bad of [{ preview_hash: 'x', model: 'm', reply: GOOD }, { preview_hash: pv.preview_hash, model: '', reply: GOOD }, { preview_hash: pv.preview_hash, model: 'm' }, { preview_hash: pv.preview_hash, model: 'm', reply: 5 }, { preview_hash: pv.preview_hash, model: 'm', reply: [] }]) {
      assert.strictEqual((await call(RES, bad)).status, 400, JSON.stringify(bad).slice(0, 60));
    }
  });
  await withApp({ append: async () => { const e = new Error('version 1 is not the current version'); e.code = 'stale'; throw e; } }, async ({ call, preview }) => {
    const pv = await preview();
    assert.strictEqual((await call(RES, { preview_hash: pv.preview_hash, model: 'm', reply: GOOD })).status, 409);
  });
  await withApp({ append: async () => { throw new Error('secret 123'); } }, async ({ call, preview }) => {
    const pv = await preview();
    const r = await call(RES, { preview_hash: pv.preview_hash, model: 'm', reply: GOOD });
    assert.strictEqual(r.status, 500); assert.ok(!JSON.stringify(r.json).includes('secret'));
  });
});
