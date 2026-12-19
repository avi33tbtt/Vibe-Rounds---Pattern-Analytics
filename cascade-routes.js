// VibeRounds Pattern Analytics: Test Your Cascade routes (row N4, plan CS4 and section 10). The test itself runs only as a job, POST /api/cascade/test/start (PJ6, PJ12a).
// Body: { batch, hypothesis }. Runs the hypothesis over one batch on the read-only pool and answers with counts only.
// Sign-in, the permission patterns:run and the audit rule cascade.test come from security.js. The answer never holds a patient id,
// a code value or a source reference: small cells are hidden (PD-10), and times between steps are withheld when fewer than 5 patients measured them.
// The audit entry keeps the batch, the hypothesis hash and counts only, never the hypothesis body.
// POST /api/cascade/test/start (row PJ6): the same test as a job. It answers 202 with a job id at once; the batch is read bucket by bucket with progress and
// cancel (chunked.js), then analysed; the masked answer is fetched with GET /api/jobs/:id. Audited with counts only.
// POST /api/cascade/rerun/start (row N10): {pattern_id, batch}: the saved definition on a second batch, saved as a new result of the same version, with the comparison.
// POST /api/cascade/report/start (row N9b): the same job; the result is the HTML report (masked counts only).
// POST /api/cascade/save/start (row PJ12d): the same job, plus a last step that saves the masked answer as a Draft pattern (owner pool, signed-in user). The client never sends statistics.
'use strict';
const express = require('express');
const { validSuffix } = require('./fhir-tables');
const { BATCHES_SQL } = require('./elements-routes');
const { validateHypothesis, hypothesisHash, describe, LABELS } = require('./cascade-def');
const { loadBucket, runCascade } = require('./cascade-test');
const { runChunked, DEFAULT_BUCKETS } = require('./chunked');
const { createJobs, JobError } = require('./jobs');
const { answerState } = require('./cascade-state');
const { stratify } = require('./cascade-strata');
const { saveDraft, getPattern } = require('./registry');
const { datasetVersion, missingness } = require('./cce-quality');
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
// Show all (owner ask): the same fields for every patient of a group, up to ALL_CAP per group (the job is admin only and audited like the short list); totals says how many there are.
const EXAMPLE_CAP = 5, ALL_CAP = 500;
const GROUPS = Object.freeze({ supporting: 'complete', contradicting: 'partial', incomplete: 'not_followed_up' });
function examples(events, patients, hypothesis, opts) {
  const all = !!(opts && opts.all), cap = all ? ALL_CAP : EXAMPLE_CAP;
  const rows = [...runCascade(events, patients, hypothesis).patients].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const one = (r) => ({ class: r.class, stopped_at: r.stopped_at, steps: r.at.map((e) => (e ? { date: e.t, precision: e.t_precision } : null)) });
  const by = Object.fromEntries(Object.entries(GROUPS).map(([g, c]) => [g, rows.filter((r) => r.class === c)]));
  return {
    label: LABELS.hypothesis, hypothesis_hash: hypothesisHash(hypothesis), cap, all,
    totals: Object.fromEntries(Object.entries(by).map(([g, l]) => [g, l.length])),
    groups: Object.fromEntries(Object.entries(by).map(([g, l]) => [g, l.slice(0, cap).map(one)]))
  };
}

// Row N7: the saved evidence is the masked answer itself (small cells stay hidden, PD-10): no patient id, no date, no code value.
const TITLE_MAX = 200;
function candidateOf(body, out, hypothesis) {
  const title = body.title === undefined ? out.description : body.title;
  const c = { kind: 'hypothesis', title: typeof title === 'string' ? title.slice(0, TITLE_MAX) : title, definition: hypothesis,
    evidence: { stats: { ...out, batch: body.batch }, stat_status: out.answer_state.state, missingness: out.excluded_by_reason, time_summary: out.intervals } };
  if (body.pattern_id !== undefined) { c.pattern_id = body.pattern_id; delete c.kind; }
  return c;
}

// Row N9b: the report job. The same masked answer, then the dataset version and missingness (counts only), rendered as one HTML string.
// cascade-report.js requires this file (for answer), so it is loaded when the job runs, not at load time.
async function report(events, patients, hypothesis, { db, batch }) {
  const out = answer(events, patients, hypothesis);
  const [dataset, miss] = await Promise.all([datasetVersion(db, batch), missingness(db, batch)]);
  const html = require('./cascade-report').renderReport(out, { batch, dataset, missingness: miss });
  return { label: out.label, answer_state: out.answer_state, hypothesis_hash: out.hypothesis_hash, html };
}

// Row N10: one definition, two batches. Direction comes from the 95% interval of the odds ratio (as in the strata), size is the odds ratio.
// A masked or missing number gives null, never a guess. Agreement is shown, not called a replication.
const dirOf = (ci) => (!Array.isArray(ci) ? null : ci[0] > 1 ? 'positive' : ci[1] < 1 ? 'negative' : 'none');
function side(stats) {
  const m = stats && stats.strength && stats.strength.measures, ci = m && Array.isArray(m.or_ci95) ? m.or_ci95 : null;
  return { batch: stats && stats.batch ? stats.batch : null, state: stats && stats.answer_state ? stats.answer_state.state : null, odds_ratio: m ? m.odds_ratio : null, or_ci95: ci, direction: dirOf(ci) };
}
function compare(first, second) {
  const a = side(first), b = side(second);
  return { first: a, second: b, same_direction: a.direction && b.direction ? a.direction === b.direction : null,
    size_ratio: a.odds_ratio > 0 && b.odds_ratio > 0 ? b.odds_ratio / a.odds_ratio : null,
    ci_overlap: a.or_ci95 && b.or_ci95 ? a.or_ci95[0] <= b.or_ci95[1] && b.or_ci95[0] <= a.or_ci95[1] : null,
    note: 'null means not comparable (a small cell hid the numbers). Agreement between two batches is not proof: they may share patients, sources or biases.' };
}
// The saved definition (current version) and its latest result, read from the registry (no patient data there). Returns { hypothesis, base } or { status, code, error }.
async function savedOf(pool, id, batch) {
  if (!/^PAT-\d{6,}$/.test(String(id))) return { status: 400, code: 'BAD_PATTERN', error: 'Choose a saved pattern.' };
  const p = await getPattern(pool, id);
  if (!p) return { status: 404, code: 'NO_PATTERN', error: 'This pattern does not exist.' };
  const v = p.versions.find((x) => x.version === p.current_version), base = p.evidence.filter((e) => e.version === p.current_version).pop();
  if (!v || !base) return { status: 409, code: 'NO_BASELINE', error: 'The pattern has no earlier result to compare with.' };
  if (base.stats && base.stats.batch === batch) return { status: 400, code: 'SAME_BATCH', error: 'Choose a second batch, not the one tested before.' };
  return { hypothesis: v.definition, base };
}

// The job: read the batch one patient bucket at a time (progress n of N, cancel between buckets), then run the same answer() as the sync route.
// Only the read is chunked here: the alternative orders and strata still need every event, so they run in the last step on what was read.
// The code locations of an error (file:line:column of each frame, never the message), so a failure can be found without logging record values.
const whereOf = (e) => (e && typeof e.stack === 'string' ? e.stack.split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 6).map((l) => l.trim().replace(/^at\s+/, '').replace(/\(?[^\s()]*[\\/]([^\\/\s()]+:\d+:\d+)\)?/, '($1)')).join(' < ') : '');
const JOB_STEPS = ['load', 'analyze'];
const SAVE_STEPS = ['load', 'analyze', 'save'];
async function runTestJob({ registry, id, db, batch, hypothesis, busy, logger, buckets = DEFAULT_BUCKETS, compute = answer, save = null }) {   // compute: answer (the test) or examples (PJ12b); save(out): the last step of the save job (PJ12d)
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
    const out = await compute(events, patients, hypothesis, { db, batch });   // compute may be async (the report reads the dataset version and missingness)
    if (!save) { registry.finish(id, { batch, ...out }); return; }
    registry.progress(id, { done: buckets + 1, step: 'save' });
    if (registry.shouldStop(id)) return;               // the write below cannot be cancelled once it starts
    const saved = await save(out);
    registry.finish(id, { batch, label: out.label, answer_state: out.answer_state, saved });
  } catch (e) {
    if (e && e.saveCode) { registry.fail(id, e.saveCode); return; }   // a refused save: plain code, nothing was written
    logger.error('Cascade test job failed:', e.code || e.name, whereOf(e));   // the message can quote record values, so only the code and the places in the code are logged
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
  // The test, the examples and the save run the same bucketed read as a job and differ only in what is computed from the rows (PJ6, PJ12b, PJ12d).
  const startJob = (path, kind, compute, saving, rerun) => app.post(path, body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const no = (status, code, error, extra) => res.status(status).json({ success: false, code, error, ...extra });
    const owner = req.user && typeof req.user.email === 'string' ? req.user.email : null;
    if (!owner) return no(403, 'NO_USER', 'Jobs need a signed-in user.');
    const { batch } = req.body || {};
    let hypothesis = (req.body || {}).hypothesis, base = null;
    if (!validSuffix(batch)) return no(400, 'BAD_BATCH', 'Choose a valid batch.');
    if (rerun) {                                       // row N10: the definition comes from the registry, never from the client
      const rp = getPool();
      if (!rp) return no(503, 'NO_DATABASE', 'The database is not available.');
      let f;
      try { f = await savedOf(rp, req.body.pattern_id, batch); } catch (e) { logger.error('Cascade rerun start failed:', e.code || e.name); return no(500, 'CASCADE_FAILED', 'Could not start the cascade test.'); }
      if (!f.hypothesis) return no(f.status, f.code, f.error);
      ({ hypothesis, base } = f);
    }
    const v = validateHypothesis(hypothesis);
    if (!v.ok) return no(400, 'BAD_HYPOTHESIS', 'The hypothesis is not valid.', { errors: v.errors });
    const db = getReadonly();
    if (!db) return no(503, 'NO_DATABASE', 'The database is not available.');
    const pool = saving ? getPool() : null;
    if (saving && !pool) return no(503, 'NO_DATABASE', 'The database is not available.');
    try {
      const batches = (await db.query(BATCHES_SQL)).rows.map((r) => r.batch).filter(validSuffix);
      if (!batches.includes(batch)) return no(404, 'NO_BATCH', 'This batch has no elements.');
      const registry = app.locals.jobs || (app.locals.jobs = createJobs());
      const busy = app.locals.busyBatches || (app.locals.busyBatches = new Map());
      const id = registry.create({ owner, kind, steps: saving ? SAVE_STEPS : JOB_STEPS, total: DEFAULT_BUCKETS + (saving ? 2 : 1) });
      // Saving is a write: it needs the owner pool and the signed-in user. The test is rerun inside the job, so the client cannot supply its own statistics.
      const save = saving ? async (out) => {
        try {
          const saved = await saveDraft(pool, candidateOf(req.body, out, hypothesis), owner);
          const kept = { id: saved.id, version: saved.version, new_version: saved.new_version, evidence_id: saved.evidence_id };
          return base ? { ...kept, baseline_evidence_id: base.id, comparison: compare(base.stats, { ...out, batch }) } : kept;   // both results stay: evidence is append-only
        } catch (e) {
          const refused = (code) => Object.assign(new Error(code), { saveCode: code });
          if (/does not exist/.test(e.message)) throw refused('NO_PATTERN');
          if (e.code || !/^(candidate|pattern_id|a user|invalid definition|evidence|run_id|missingness|time_summary|sample_refs)/.test(e.message)) throw e;
          throw refused('BAD_SAVE');
        }
      } : null;
      req.auditDetails = { batch, hypothesis_hash: hypothesisHash(hypothesis), steps: v.definition.steps.length, buckets: DEFAULT_BUCKETS, ...(kind === 'cascade-examples' ? { all: req.body.all === true } : {}), ...(rerun ? { pattern_id: req.body.pattern_id } : {}) };
      const run = kind === 'cascade-examples' && req.body.all === true ? (e, pt, h) => examples(e, pt, h, { all: true }) : compute;   // owner ask: Show all
      runTestJob({ registry, id, db, batch, hypothesis, busy, logger, compute: run, save });   // not awaited: the reply does not wait for the work
      res.status(202).json({ success: true, job_id: id });
    } catch (e) {
      if (e instanceof JobError && /^JOB_LIMIT/.test(e.code)) return no(429, 'TOO_MANY_JOBS', 'Too many jobs are running. Wait for one to finish or cancel it.');
      logger.error(`Cascade ${kind} start failed:`, e.code || e.name);
      no(500, 'CASCADE_FAILED', 'Could not start the cascade test.');
    }
  });
  startJob('/api/cascade/test/start', 'cascade-test', answer);
  startJob('/api/cascade/examples/start', 'cascade-examples', examples);
  startJob('/api/cascade/save/start', 'cascade-save', answer, true);
  startJob('/api/cascade/report/start', 'cascade-report', report);
  startJob('/api/cascade/rerun/start', 'cascade-rerun', answer, true, true);   // row N10
}

module.exports = { EXAMPLE_CAP, ALL_CAP, JOB_STEPS, SAVE_STEPS, whereOf, answer, examples, report, compare, runTestJob, register };
