// VibeRounds Pattern Analytics: Test Your Cascade routes (row N4, plan CS4 and section 10). The test itself runs only as a job, POST /api/cascade/test/start (PJ6, PJ12a).
// Body: { batch, hypothesis }. Runs the hypothesis over one batch on the read-only pool and answers with counts only.
// Sign-in, the permission patterns:run and the audit rule cascade.test come from security.js. The answer never holds a patient id,
// a code value or a source reference: small cells are hidden (PD-10), and times between steps are withheld when fewer than 5 patients measured them.
// The audit entry keeps the batch, the hypothesis hash and counts only, never the hypothesis body.
// POST /api/cascade/test/start (row PJ6): the same test as a job. It answers 202 with a job id at once; the batch is read bucket by bucket with progress and
// cancel (chunked.js), then analysed; the masked answer is fetched with GET /api/jobs/:id. The sync route stays for tiny batches. Both audit counts only.
'use strict';
const express = require('express');
const { validSuffix } = require('./fhir-tables');
const { BATCHES_SQL } = require('./elements-routes');
const { validateHypothesis, hypothesisHash, describe, LABELS } = require('./cascade-def');
const { loadBatch, loadBucket, runCascade } = require('./cascade-test');
const { runChunked, DEFAULT_BUCKETS } = require('./chunked');
const { createJobs, JobError } = require('./jobs');
const { answerState } = require('./cascade-state');
const { stratify } = require('./cascade-strata');
const { saveDraft } = require('./registry');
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
  const raw = strength(run, { mask: false });
  const excluded = run.excluded_by_reason;
  const state = answerState({ ...raw.table, not_followed_up: raw.left_out.not_followed_up, unusable_dates: (excluded.unusable_dates || 0) + (excluded.imprecise_dates || 0), eligible: run.eligible },
    validateHypothesis(hypothesis).definition.parameters);
  return {
    answer_state: state,                                        // one of six (PD-32), with the reason
    label: LABELS.hypothesis,                                   // "pre-specified"
    hypothesis_hash: hypothesisHash(hypothesis), description: describe(hypothesis),
    total: hide(run.total), eligible: hide(run.eligible), by_class: hideAll(run.by_class),
    excluded_by_reason: hideAll(run.excluded_by_reason), partial_by_stop: hideAll(run.partial_by_stop),
    intervals: { patients: hide(run.intervals.patients), gaps: run.intervals.gaps.map(maskGap), span: maskGap(run.intervals.span) },
    strength: strength(run, { mask: true }),
    alternative_orders: compareOrders(events, patients, hypothesis, { mask: true }),
    strata: stratify(events, patients, hypothesis, { mask: true }),   // crude beside strata (PD-33, row N12)
    limitations: [...LIMITS, 'Finding the sequence shows neither cause nor clinical usefulness.', 'Changing the definition after seeing results makes a new version.']
  };
}

// Example patients (row N6a, CS5): supporting = complete, contradicting = partial, incomplete = not followed up.
// Up to 5 of each, lowest id first. Class, stop step and step dates only: no id, birth date, sex or code.
const EXAMPLE_CAP = 5;
const GROUPS = Object.freeze({ supporting: 'complete', contradicting: 'partial', incomplete: 'not_followed_up' });
function examples(events, patients, hypothesis) {
  const rows = [...runCascade(events, patients, hypothesis).patients].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const one = (r) => ({ class: r.class, stopped_at: r.stopped_at, steps: r.at.map((e) => (e ? { date: e.t, precision: e.t_precision } : null)) });
  return {
    label: LABELS.hypothesis, hypothesis_hash: hypothesisHash(hypothesis), cap: EXAMPLE_CAP,
    groups: Object.fromEntries(Object.entries(GROUPS).map(([g, c]) => [g, rows.filter((r) => r.class === c).slice(0, EXAMPLE_CAP).map(one)]))
  };
}

// Row N7: the saved evidence is the masked answer itself (small cells stay hidden, PD-10): no patient id, no date, no code value.
const TITLE_MAX = 200;
function candidateOf(body, out, hypothesis) {
  const title = body.title === undefined ? out.description : body.title;
  const c = { kind: 'hypothesis', title: typeof title === 'string' ? title.slice(0, TITLE_MAX) : title, definition: hypothesis,
    evidence: { stats: out, stat_status: out.answer_state.state, missingness: out.excluded_by_reason, time_summary: out.intervals } };
  if (body.pattern_id !== undefined) { c.pattern_id = body.pattern_id; delete c.kind; }
  return c;
}

// The job: read the batch one patient bucket at a time (progress n of N, cancel between buckets), then run the same answer() as the sync route.
// Only the read is chunked here: the alternative orders and strata still need every event, so they run in the last step on what was read.
const JOB_STEPS = ['load', 'analyze'];
async function runTestJob({ registry, id, db, batch, hypothesis, busy, logger, buckets = DEFAULT_BUCKETS, compute = answer }) {   // compute: answer (the test) or examples (PJ12b)
  busy.set(batch, (busy.get(batch) || 0) + 1);       // populations-routes busy(): a delete must not drop the tables under a running job
  try {
    const events = [], patients = [];
    const r = await runChunked({
      buckets, shouldStop: () => registry.shouldStop(id),
      onProgress: (p) => registry.progress(id, { done: p.done, total: p.total + 1, step: 'load' }),
      work: async (bucket) => { const x = await loadBucket(db, batch, buckets, bucket); for (const e of x.events) events.push(e); for (const p of x.patients) patients.push(p); return {}; }
    });
    if (r.stopped) return;                           // cancelled or stalled: the registry already holds the state
    registry.progress(id, { done: buckets, step: 'analyze' });
    await new Promise((resolve) => setImmediate(resolve));
    if (registry.shouldStop(id)) return;
    registry.finish(id, { batch, ...compute(events, patients, hypothesis) });
  } catch (e) {
    logger.error('Cascade test job failed:', e.code || e.name);   // the message can quote record values
    registry.fail(id, 'CASCADE_FAILED');
  } finally {
    const n = (busy.get(batch) || 1) - 1;
    if (n > 0) busy.set(batch, n); else busy.delete(batch);
  }
}

function register(app, { getReadonly = () => null, getPool = () => null, logger = console } = {}) {
  const parse = express.json({ limit: '64kb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });
  // Both routes check the request the same way; only what is computed from the loaded rows differs.
  const route = (path, compute, shownIn, save) => app.post(path, body, async (req, res) => {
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
      const out = compute(events, patients, hypothesis);
      req.auditDetails = { batch, hypothesis_hash: out.hypothesis_hash, steps: v.definition.steps.length, patients: patients.length, ...shownIn(out) };
      if (save) {
        // Saving is a write: it needs the owner pool and the signed-in user. The test is rerun here, so the client cannot supply its own statistics.
        const pool = getPool(), who = req.user && req.user.email;
        if (!who) return no(403, 'NO_USER', 'Saving needs a signed-in user.');
        if (!pool) return no(503, 'NO_DATABASE', 'The database is not available.');
        let saved;
        try { saved = await saveDraft(pool, candidateOf(req.body, out, hypothesis), who); } catch (e) {
          if (/does not exist/.test(e.message)) return no(404, 'NO_PATTERN', 'That pattern does not exist.');
          if (e.code || !/^(candidate|pattern_id|a user|invalid definition|evidence|run_id|missingness|time_summary|sample_refs)/.test(e.message)) throw e;
          return no(400, 'BAD_SAVE', 'The pattern could not be saved as given.');
        }
        Object.assign(req.auditDetails, { pattern_id: saved.id, version: saved.version, new_version: saved.new_version });
        return res.json({ success: true, batch, label: out.label, answer_state: out.answer_state, saved: { id: saved.id, version: saved.version, new_version: saved.new_version, evidence_id: saved.evidence_id } });
      }
      res.json({ success: true, batch, ...out });
    } catch (e) {
      logger.error('Cascade test failed:', e.code || e.name);   // the message can quote record values
      no(500, 'CASCADE_FAILED', 'Could not test the cascade.');
    }
  });
  // The test and the examples run the same bucketed read as a job and differ only in what is computed from the rows (PJ6, PJ12b).
  const startJob = (path, kind, compute) => app.post(path, body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const no = (status, code, error, extra) => res.status(status).json({ success: false, code, error, ...extra });
    const owner = req.user && typeof req.user.email === 'string' ? req.user.email : null;
    if (!owner) return no(403, 'NO_USER', 'Jobs need a signed-in user.');
    const { batch, hypothesis } = req.body || {};
    if (!validSuffix(batch)) return no(400, 'BAD_BATCH', 'Choose a valid batch.');
    const v = validateHypothesis(hypothesis);
    if (!v.ok) return no(400, 'BAD_HYPOTHESIS', 'The hypothesis is not valid.', { errors: v.errors });
    const db = getReadonly();
    if (!db) return no(503, 'NO_DATABASE', 'The database is not available.');
    try {
      const batches = (await db.query(BATCHES_SQL)).rows.map((r) => r.batch).filter(validSuffix);
      if (!batches.includes(batch)) return no(404, 'NO_BATCH', 'This batch has no elements.');
      const registry = app.locals.jobs || (app.locals.jobs = createJobs());
      const busy = app.locals.busyBatches || (app.locals.busyBatches = new Map());
      const id = registry.create({ owner, kind, steps: JOB_STEPS, total: DEFAULT_BUCKETS + 1 });
      req.auditDetails = { batch, hypothesis_hash: hypothesisHash(hypothesis), steps: v.definition.steps.length, buckets: DEFAULT_BUCKETS };
      runTestJob({ registry, id, db, batch, hypothesis, busy, logger, compute });   // not awaited: the reply does not wait for the work
      res.status(202).json({ success: true, job_id: id });
    } catch (e) {
      if (e instanceof JobError && /^JOB_LIMIT/.test(e.code)) return no(429, 'TOO_MANY_JOBS', 'Too many jobs are running. Wait for one to finish or cancel it.');
      logger.error(`Cascade ${kind} start failed:`, e.code || e.name);
      no(500, 'CASCADE_FAILED', 'Could not start the cascade test.');
    }
  });
  startJob('/api/cascade/test/start', 'cascade-test', answer);
  startJob('/api/cascade/examples/start', 'cascade-examples', examples);
  route('/api/cascade/save', answer, () => ({}), true);
  route('/api/cascade/examples', examples, (out) => Object.fromEntries(Object.entries(out.groups).map(([g, list]) => [`shown_${g}`, list.length])));
}

module.exports = { EXAMPLE_CAP, JOB_STEPS, answer, examples, runTestJob, register };
