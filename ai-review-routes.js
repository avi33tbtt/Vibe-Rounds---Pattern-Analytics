// VibeRounds Pattern Analytics: AI review routes (rows E2c and E2d, plan sections 9, 10 and 5.5, PD-13).
// E2c: POST /api/patterns/:id/ai-preview  body { accept_disclaimer?: "PDISC-1" }
//   Checks the master switch and the disclaimer acceptance (ai-review-gate.js), builds the E1 request (ai-review-schema.js buildInput) from the CURRENT version
//   and its LATEST evidence run, stores the request hash for this session, and returns { request, schema, preview_hash, binding, disclaimer }.
//   The browser then calls its own model with the request (PD-13); the server never calls a model and never sends data anywhere.
// E2d: POST /api/patterns/:id/ai-result  body { preview_hash, model, reply }  (reply: the model's text or one JSON object)
//   Rebuilds the request from the CURRENT version and LATEST run and needs its hash to equal preview_hash AND to be stored by this session (single use), so a result can only
//   answer a request the person previewed. Runs checkOutput (ai-review-schema.js) and appends one row: a reply that fails the checks is an ERROR row with the reasons, never a pass.
//   Returns { review, ok, errors, flags }. Never calls a model. The audit entry holds ids, status and plausibility only, never the reply text.
// Sign-in, the permission (patterns:ai-review) and the audit rule (pattern.review.ai) come from security.js. The audit entry holds ids and the hash only.
// The session key is the SHA-256 of the session cookie token: the raw token is never stored. Never reads patient data: only aggregate registry rows.
'use strict';

const express = require('express');
const { auth } = require('./security');
const { getPattern } = require('./registry');
const { buildInput, checkOutput, INSTRUCTIONS, OUTPUT_SCHEMA, PROMPT_VERSION } = require('./ai-review-schema');
const { appendAiReview, MAX_ERROR } = require('./ai-review');
const { createGate, hashRequest, DISCLAIMER_VERSION, DISCLAIMER_TEXT } = require('./ai-review-gate');

const STATUS = { disabled: 403, consent: 403, too_large: 413, invalid: 400, no_preview: 409, not_found: 404, no_evidence: 409, stale: 409 };   // codes thrown by the gate, the loader step and ai-review.js
const MAX_REPLY = 60000;
const COOKIE = 'vr_session';

const sessionKeyOf = (req) => {
  const tok = auth.pure.parseCookies(req.headers.cookie)[COOKIE];
  return tok ? auth.pure.sha256hex(tok) : null;
};

function register(app, { getPool = () => null, logger = console, gate = createGate(), keyOf = sessionKeyOf, get = getPattern, append = appendAiReview } = {}) {
  const parse = express.json({ limit: '4kb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });
  const no = (res, status, code, error) => res.status(status).json({ success: false, code, error });

  const fail = (code, msg) => { const e = new Error(msg); e.code = code; throw e; };
  // The one place the request is built, for the preview and for the result: the CURRENT version, its LATEST run, aggregate fields only (sample_refs are never passed).
  async function prepare(pool, id) {
    const p = await get(pool, id);
    if (!p) fail('not_found', `pattern ${id} does not exist`);
    const v = p.versions.find((x) => x.version === p.current_version);
    const runs = p.evidence.filter((e) => e.version === p.current_version);
    const run = runs[runs.length - 1];                                     // evidence rows come oldest first: the last one is the latest run
    if (!v || !run) fail('no_evidence', 'this version has no evidence run to review');
    const built = buildInput({ id: p.id, kind: p.kind, version: v.version, title: v.title, definition: v.definition },
      { stats: run.stats, stat_status: run.stat_status, missingness: run.missingness, time_summary: run.time_summary });
    const request = { prompt_version: PROMPT_VERSION, instructions: INSTRUCTIONS, input: built.input };
    return { built, request, binding: { pattern_id: p.id, version: v.version, evidence_id: run.id } };
  }
  const caught = (res, e, what) => {
    const status = STATUS[e.code];
    if (status) return no(res, status, String(e.code).toUpperCase(), e.message);
    logger.error(`${what} failed:`, [e.code || e.name, e.routine, e.table, e.column].filter(Boolean).join(' '));   // the message can quote values: codes and names only
    return no(res, 500, what === 'AI preview' ? 'PREVIEW_FAILED' : 'RESULT_FAILED', what === 'AI preview' ? 'Could not prepare the AI review request.' : 'Could not save the AI review.');
  };

  app.post('/api/patterns/:id/ai-preview', body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user || typeof req.user.email !== 'string' || !req.user.email.trim()) return no(res, 403, 'NO_USER', 'AI review needs a signed-in user.');
    const key = keyOf(req);
    if (!key) return no(res, 403, 'NO_SESSION', 'AI review needs a signed-in session.');
    const input = req.body === undefined || req.body === null || (typeof req.body === 'object' && !Array.isArray(req.body) && !Object.keys(req.body).length) ? {} : req.body;
    if (typeof input !== 'object' || Array.isArray(input)) return no(res, 400, 'INVALID', 'the body must be an object');
    try {
      gate.requireAccess(key, input.accept_disclaimer);                       // switch first, then the disclaimer
      const pool = getPool();
      if (!pool) return no(res, 503, 'NO_DATABASE', 'The database is not available.');
      const { request, binding } = await prepare(pool, req.params.id);
      const preview_hash = gate.storePreview(key, binding, request);
      req.auditDetails = { pattern_id: binding.pattern_id, version: binding.version, evidence_id: binding.evidence_id, preview_hash };
      res.status(200).json({ success: true, request, schema: OUTPUT_SCHEMA, preview_hash, binding, disclaimer: { version: DISCLAIMER_VERSION, text: DISCLAIMER_TEXT } });
    } catch (e) { caught(res, e, 'AI preview'); }
  });

  const parseResult = express.json({ limit: '80kb' });
  const resultBody = (req, res, next) => parseResult(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });

  app.post('/api/patterns/:id/ai-result', resultBody, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user || typeof req.user.email !== 'string' || !req.user.email.trim()) return no(res, 403, 'NO_USER', 'AI review needs a signed-in user.');
    const key = keyOf(req);
    if (!key) return no(res, 403, 'NO_SESSION', 'AI review needs a signed-in session.');
    const b = req.body;
    if (b === null || typeof b !== 'object' || Array.isArray(b)) return no(res, 400, 'INVALID', 'the body must be an object');
    if (typeof b.preview_hash !== 'string' || !/^[0-9a-f]{64}$/.test(b.preview_hash)) return no(res, 400, 'INVALID', 'preview_hash is needed (from ai-preview)');
    if (typeof b.model !== 'string' || !b.model.trim() || b.model.length > 200) return no(res, 400, 'INVALID', 'model must be text of 1 to 200 characters');
    const isObj = b.reply !== null && typeof b.reply === 'object' && !Array.isArray(b.reply);
    if (!isObj && (typeof b.reply !== 'string' || b.reply.length > MAX_REPLY)) return no(res, 400, 'INVALID', `reply must be the model's text (up to ${MAX_REPLY} characters) or one JSON object`);
    try {
      if (!gate.enabled()) fail('disabled', 'AI review is switched off (LLM_PATTERN_REVIEW_ENABLED is not true)');
      const pool = getPool();
      if (!pool) return no(res, 503, 'NO_DATABASE', 'The database is not available.');
      const { built, request, binding } = await prepare(pool, req.params.id);
      if (hashRequest(request) !== b.preview_hash) fail('no_preview', 'the pattern or its evidence changed since the preview: preview the request again');
      gate.takePreview(key, b.preview_hash, binding);                        // must be stored by this session for this pattern, version and run; single use
      const chk = checkOutput(b.reply, built);
      const base = { ...binding, model: b.model.trim(), prompt_version: PROMPT_VERSION, preview_hash: b.preview_hash, flags: chk.flags };
      const row = chk.ok
        ? { ...base, status: 'ok', output: chk.output }
        : { ...base, status: 'error', error: `The reply failed the checks: ${chk.errors.join('; ')}`.slice(0, MAX_ERROR) };   // a bad reply is an error row, never a pass
      const review = await append(pool, row, req.user.email);
      req.auditDetails = { pattern_id: review.pattern_id, version: review.version, evidence_id: review.evidence_id, status: review.status, plausibility: review.plausibility || 'none', review_id: review.id };
      res.status(201).json({ success: true, review, ok: chk.ok, errors: chk.errors, flags: chk.flags });
    } catch (e) { caught(res, e, 'AI result'); }
  });
}

module.exports = { register, STATUS, GATE_STATUS: STATUS, sessionKeyOf };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.strictEqual(typeof register, 'function');
  assert.strictEqual(sessionKeyOf({ headers: {} }), null);
  assert.match(sessionKeyOf({ headers: { cookie: 'a=1; vr_session=tok' } }), /^[0-9a-f]{64}$/);
  assert.strictEqual(sessionKeyOf({ headers: { cookie: 'vr_session=tok' } }), sessionKeyOf({ headers: { cookie: 'x=1; vr_session=tok' } }));
  console.log('ai-review-routes self-test ok');
}
