// VibeRounds Pattern Analytics: POST /api/cascade/test (row N4, plan CS4 and section 10).
// Body: { batch, hypothesis }. Runs the hypothesis over one batch on the read-only pool and answers with counts only.
// Sign-in, the permission patterns:run and the audit rule cascade.test come from security.js. The answer never holds a patient id,
// a code value or a source reference: small cells are hidden (PD-10), and times between steps are withheld when fewer than 5 patients measured them.
// The audit entry keeps the batch, the hypothesis hash and counts only, never the hypothesis body.
'use strict';
const express = require('express');
const { validSuffix } = require('./fhir-tables');
const { BATCHES_SQL } = require('./elements-routes');
const { validateHypothesis, hypothesisHash, describe, LABELS } = require('./cascade-def');
const { loadBatch, runCascade } = require('./cascade-test');
const { strength, compareOrders, hide, MIN_CELL, LIMITS } = require('./cascade-strength');

const hideAll = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, hide(v)]));
// A time summary is shown only when at least 5 patients measured it; otherwise its numbers are withheld.
function maskGap(g) {
  const shown = g.n_measured >= MIN_CELL;
  return { n_measured: hide(g.n_measured), n_not_measurable: hide(g.n_not_measurable), n_not_reached: hide(g.n_not_reached),
    median: shown ? g.median : null, q1: shown ? g.q1 : null, q3: shown ? g.q3 : null, min: shown ? g.min : null, max: shown ? g.max : null };
}

// The whole answer from loaded rows. Pure, so it can be tested without a server.
function answer(events, patients, hypothesis) {
  const run = runCascade(events, patients, hypothesis);
  return {
    label: LABELS.hypothesis,                                   // "pre-specified"
    hypothesis_hash: hypothesisHash(hypothesis), description: describe(hypothesis),
    total: hide(run.total), eligible: hide(run.eligible), by_class: hideAll(run.by_class),
    excluded_by_reason: hideAll(run.excluded_by_reason), partial_by_stop: hideAll(run.partial_by_stop),
    intervals: { patients: hide(run.intervals.patients), gaps: run.intervals.gaps.map(maskGap), span: maskGap(run.intervals.span) },
    strength: strength(run, { mask: true }),
    alternative_orders: compareOrders(events, patients, hypothesis, { mask: true }),
    limitations: [...LIMITS, 'Finding the sequence shows neither cause nor clinical usefulness.', 'Changing the definition after seeing results makes a new version.']
  };
}

function register(app, { getReadonly = () => null, logger = console } = {}) {
  const parse = express.json({ limit: '64kb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });
  app.post('/api/cascade/test', body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const no = (status, code, error, extra) => res.status(status).json({ success: false, code, error, ...extra });
    const { batch, hypothesis } = req.body || {};
    if (!validSuffix(batch)) return no(400, 'BAD_BATCH', 'Choose a valid batch.');
    const v = validateHypothesis(hypothesis);
    if (!v.ok) return no(400, 'BAD_HYPOTHESIS', 'The hypothesis is not valid.', { errors: v.errors });
    const db = getReadonly();
    if (!db) return no(503, 'NO_DATABASE', 'The database is not available.');
    try {
      const batches = (await db.query(BATCHES_SQL)).rows.map((r) => r.batch).filter(validSuffix);
      if (!batches.includes(batch)) return no(404, 'NO_BATCH', 'This batch has no elements.');
      const { events, patients } = await loadBatch(db, batch);
      const out = answer(events, patients, hypothesis);
      req.auditDetails = { batch, hypothesis_hash: out.hypothesis_hash, steps: v.definition.steps.length, patients: patients.length };
      res.json({ success: true, batch, ...out });
    } catch (e) {
      logger.error('Cascade test failed:', e.code || e.name);   // the message can quote record values
      no(500, 'CASCADE_FAILED', 'Could not test the cascade.');
    }
  });
}

module.exports = { answer, register };
