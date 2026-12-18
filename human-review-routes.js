// VibeRounds Pattern Analytics: the human review route (row F2, plan section 10, PD-7, PD-18).
// POST /api/patterns/:id/human-review  body { version, evidence_id, decision, note?, limitations_ack? }
// Sign-in, the permission (patterns:review) and the audit rule (pattern.review.human) come from security.js. The reviewer is the signed-in user, never a body field.
// The path id wins: a body pattern_id that differs is refused. Uses the owner pool (appendDecision writes one append-only row). Never reads patient data.
// The audit entry holds ids and the decision only (req.auditDetails), never the note.
'use strict';

const express = require('express');
const { appendDecision } = require('./human-review');

const STATUS = { invalid: 400, not_found: 404, stale: 409, second_reviewer: 403 };   // codes thrown by human-review.js

function register(app, { getPool = () => null, logger = console, append = appendDecision } = {}) {
  const parse = express.json({ limit: '16kb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });

  app.post('/api/patterns/:id/human-review', body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const no = (status, code, error) => res.status(status).json({ success: false, code, error });
    const reviewer = req.user && typeof req.user.email === 'string' && req.user.email.trim() ? req.user.email : null;
    if (!reviewer) return no(403, 'NO_USER', 'Reviewing needs a signed-in user.');
    const input = req.body;
    if (input === null || typeof input !== 'object' || Array.isArray(input)) return no(400, 'INVALID', 'decision must be an object');
    if (input.pattern_id !== undefined && input.pattern_id !== req.params.id) return no(400, 'INVALID', 'pattern_id in the body does not match the address');
    const pool = getPool();
    if (!pool) return no(503, 'NO_DATABASE', 'The database is not available.');
    try {
      const r = await append(pool, { ...input, pattern_id: req.params.id }, reviewer);
      req.auditDetails = { pattern_id: r.pattern_id, version: r.version, evidence_id: r.evidence_id, decision: r.decision, review_id: r.id };
      res.status(201).json({ success: true, review: r });
    } catch (e) {
      const status = STATUS[e.code];
      if (status) return no(status, String(e.code).toUpperCase(), e.message);
      logger.error('Human review failed:', [e.code || e.name, e.routine, e.table, e.column].filter(Boolean).join(' '));   // the message can quote values: codes and names only
      no(500, 'REVIEW_FAILED', 'Could not save the review.');
    }
  });
}

module.exports = { register, STATUS };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.strictEqual(typeof register, 'function');
  assert.deepStrictEqual(Object.keys(STATUS).sort(), ['invalid', 'not_found', 'second_reviewer', 'stale']);
  console.log('human-review-routes self-test ok');
}
