// VibeRounds Pattern Analytics: AI review routes (rows E2c and E2d, plan sections 9 and 10, PD-13).
// E2c: POST /api/patterns/:id/ai-preview  body { accept_disclaimer?: "PDISC-1" }
//   Checks the master switch and the disclaimer acceptance (ai-review-gate.js), builds the E1 request (ai-review-schema.js buildInput) from the CURRENT version
//   and its LATEST evidence run, stores the request hash for this session, and returns { request, schema, preview_hash, binding, disclaimer }.
//   The browser then calls its own model with the request (PD-13); the server never calls a model and never sends data anywhere.
// Sign-in, the permission (patterns:ai-review) and the audit rule (pattern.review.ai) come from security.js. The audit entry holds ids and the hash only.
// The session key is the SHA-256 of the session cookie token: the raw token is never stored. Never reads patient data: only aggregate registry rows.
'use strict';

const express = require('express');
const { auth } = require('./security');
const { getPattern } = require('./registry');
const { buildInput, INSTRUCTIONS, OUTPUT_SCHEMA, PROMPT_VERSION } = require('./ai-review-schema');
const { createGate, DISCLAIMER_VERSION, DISCLAIMER_TEXT } = require('./ai-review-gate');

const GATE_STATUS = { disabled: 403, consent: 403, too_large: 413, invalid: 400, no_preview: 409 };   // codes thrown by ai-review-gate.js
const COOKIE = 'vr_session';

const sessionKeyOf = (req) => {
  const tok = auth.pure.parseCookies(req.headers.cookie)[COOKIE];
  return tok ? auth.pure.sha256hex(tok) : null;
};

function register(app, { getPool = () => null, logger = console, gate = createGate(), keyOf = sessionKeyOf, get = getPattern } = {}) {
  const parse = express.json({ limit: '4kb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });
  const no = (res, status, code, error) => res.status(status).json({ success: false, code, error });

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
      const p = await get(pool, req.params.id);
      if (!p) return no(res, 404, 'NOT_FOUND', `pattern ${req.params.id} does not exist`);
      const v = p.versions.find((x) => x.version === p.current_version);
      const runs = p.evidence.filter((e) => e.version === p.current_version);
      const run = runs[runs.length - 1];                                     // evidence rows come oldest first: the last one is the latest run
      if (!v || !run) return no(res, 409, 'NO_EVIDENCE', 'this version has no evidence run to review');
      const built = buildInput({ id: p.id, kind: p.kind, version: v.version, title: v.title, definition: v.definition },
        { stats: run.stats, stat_status: run.stat_status, missingness: run.missingness, time_summary: run.time_summary });   // sample_refs are never passed
      const request = { prompt_version: PROMPT_VERSION, instructions: INSTRUCTIONS, input: built.input };
      const binding = { pattern_id: p.id, version: v.version, evidence_id: run.id };
      const preview_hash = gate.storePreview(key, binding, request);
      req.auditDetails = { pattern_id: p.id, version: v.version, evidence_id: run.id, preview_hash };
      res.status(200).json({ success: true, request, schema: OUTPUT_SCHEMA, preview_hash, binding, disclaimer: { version: DISCLAIMER_VERSION, text: DISCLAIMER_TEXT } });
    } catch (e) {
      const status = GATE_STATUS[e.code] || (e.code === 'invalid' ? 400 : 0);
      if (status) return no(res, status, String(e.code).toUpperCase(), e.message);
      logger.error('AI preview failed:', [e.code || e.name, e.routine, e.table, e.column].filter(Boolean).join(' '));   // the message can quote values: codes and names only
      no(res, 500, 'PREVIEW_FAILED', 'Could not prepare the AI review request.');
    }
  });
}

module.exports = { register, GATE_STATUS, sessionKeyOf };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.strictEqual(typeof register, 'function');
  assert.strictEqual(sessionKeyOf({ headers: {} }), null);
  assert.match(sessionKeyOf({ headers: { cookie: 'a=1; vr_session=tok' } }), /^[0-9a-f]{64}$/);
  assert.strictEqual(sessionKeyOf({ headers: { cookie: 'vr_session=tok' } }), sessionKeyOf({ headers: { cookie: 'x=1; vr_session=tok' } }));
  console.log('ai-review-routes self-test ok');
}
