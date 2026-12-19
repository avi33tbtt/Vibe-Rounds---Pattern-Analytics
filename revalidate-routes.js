// VibeRounds Pattern Analytics: revalidation route (row G2, plan §5.4 and §10, TRACKER rule 10).
// POST /api/revalidate: body { batch, patterns: [{ pattern_id, version }], rel_tolerance? }. Starts ONE revalidation run as a job and answers 202 with { success, job_id } at once; the result comes from GET /api/jobs/:id.
// - batch: one batch id that has elements. patterns: 1 to 20 different pattern versions (PAT-000001 style id, whole version). rel_tolerance: optional, passed to classify (revalidate.js).
// - The job: startRun (a pa_run row, kind revalidation), then for each pattern version: read its definition and its LATEST evidence (owner pool, SELECT), revalidateVersion on the batch (READ-ONLY pool), then ONE transaction that appends the new pa_evidence row
//   (run_id set) and the pa_revalidation row (revalidation-schema.js); at the end finishRun sets n_tests once. Nothing else is written: pa_review_human, pa_review_ai, pa_pattern and pa_pattern_version are never touched, so an earlier verification stays as it was (G3 moves the label).
// - A version that has no evidence yet, or whose definition cannot be recomputed (revalidate.js codes unsupported_definition, no_recompute, invalid), is listed under skipped with a code; the others go on. Cancel is seen between versions.
// - The result holds ids, classification words and reason words only: no counts, no delta (those are stored), never a patient id. Permission patterns:run and the audit rule pattern.revalidate come from security.js; req.auditDetails keeps the batch and the number of versions.
// - busy map: the batch counts as busy while the job runs, so populations-routes cannot delete its tables under it. The job is not awaited. 429 at the job limit.
'use strict';
const express = require('express');
const { validSuffix } = require('./fhir-tables');
const { BATCHES_SQL } = require('./elements-routes');
const { createJobs, JobError } = require('./jobs');
const { startRun, finishRun } = require('./run');
const { revalidateVersion } = require('./revalidate');

const ALGORITHM = 'pattern-revalidation', ALGO_VERSION = '1', JOB_STEPS = Object.freeze(['start', 'revalidate', 'finish']);
const MAX_PATTERNS = 20, ID = /^PAT-[0-9]{1,12}$/, SKIP = ['unsupported_definition', 'no_recompute', 'invalid'];
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const bad = (msg) => { const e = new Error(msg); e.code = 'invalid'; throw e; };

// readBody(body): { batch, refs, opts } or an invalid error with a plain reason.
function readBody(b) {
  if (!isObj(b)) bad('The body must be an object.');
  for (const k of Object.keys(b)) if (!['batch', 'patterns', 'rel_tolerance'].includes(k)) bad(`${k} is not a field of a revalidation.`);
  if (!validSuffix(b.batch)) bad('Choose a valid batch.');
  if (!Array.isArray(b.patterns) || b.patterns.length < 1 || b.patterns.length > MAX_PATTERNS) bad(`patterns must list 1 to ${MAX_PATTERNS} pattern versions.`);
  const seen = new Set(), refs = b.patterns.map((p, i) => {
    if (!isObj(p) || Object.keys(p).some((k) => k !== 'pattern_id' && k !== 'version')) bad(`patterns[${i}] must be { pattern_id, version }.`);
    if (typeof p.pattern_id !== 'string' || !ID.test(p.pattern_id) || !Number.isInteger(p.version) || p.version < 1) bad(`patterns[${i}] needs a pattern id like PAT-000001 and a whole version.`);
    const key = `${p.pattern_id}/${p.version}`;
    if (seen.has(key)) bad(`patterns[${i}] is listed twice.`);
    seen.add(key);
    return { pattern_id: p.pattern_id, version: p.version };
  });
  const t = b.rel_tolerance;
  if (t !== undefined && !(typeof t === 'number' && t > 0 && t < 1)) bad('rel_tolerance must be a number above 0 and below 1.');
  return { batch: b.batch, refs, opts: t === undefined ? {} : { rel_tolerance: t } };
}

const LATEST = `SELECT v.definition, e.id AS evidence_id, e.stats, e.stat_status, e.time_summary
  FROM pa_pattern_version v LEFT JOIN LATERAL (SELECT id, stats, stat_status, time_summary FROM pa_evidence WHERE pattern_id = v.pattern_id AND version = v.version ORDER BY id DESC LIMIT 1) e ON true
  WHERE v.pattern_id = $1 AND v.version = $2`;

// Append the new evidence row and the comparison row together, or neither.
async function store(pool, ref, runId, from, r, user) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ev = r.evidence, to = (await client.query('INSERT INTO pa_evidence (run_id, pattern_id, version, stats, stat_status, missingness, time_summary, sample_refs) VALUES ($1, $2, $3, $4, $5, NULL, $6, NULL) RETURNING id',
      [runId, ref.pattern_id, ref.version, JSON.stringify(ev.stats), ev.stat_status, ev.time_summary === undefined ? null : JSON.stringify(ev.time_summary)])).rows[0].id;
    const rv = (await client.query('INSERT INTO pa_revalidation (pattern_id, version, from_evidence, to_evidence, classification, delta, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
      [ref.pattern_id, ref.version, from, to, r.classification, JSON.stringify(r.delta), user])).rows[0].id;
    await client.query('COMMIT');
    return { evidence_id: String(to), revalidation_id: String(rv) };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function runRevalidation({ registry, id, db, readDb, run, batch, refs, opts, logger = console, version }) {
  const stop = () => registry.shouldStop(id);
  try {
    if (!registry.progress(id, { done: 0, total: refs.length + 2, step: 'start' })) return;
    const record = await startRun(db, { kind: 'revalidation', ...run, batches: [batch], params: { kinds: ['revalidation'], params: {}, demo_values: false } }, { readDb, version });
    if (stop() || !registry.progress(id, { done: 1, step: 'revalidate' })) return;
    const items = [], skipped = [];
    for (const ref of refs) {
      if (stop()) return;
      const row = (await db.query(LATEST, [ref.pattern_id, ref.version])).rows[0];
      if (!row) skipped.push({ ...ref, code: 'no_version' });
      else if (row.evidence_id === null) skipped.push({ ...ref, code: 'no_evidence' });
      else {
        const unit = isObj(row.time_summary) && typeof row.time_summary.unit === 'string' ? { unit: row.time_summary.unit } : {};   // a temporal definition holds no unit: the earlier run did
        try {
          const r = await revalidateVersion(readDb, { definition: row.definition }, { stat_status: row.stat_status, stats: row.stats }, batch, { ...unit, ...opts });
          const saved = await store(db, ref, record.id, row.evidence_id, r, run.run_by);
          items.push({ ...ref, classification: r.classification, reasons: r.reasons, ...saved });
        } catch (e) {
          if (!e || !SKIP.includes(e.code)) throw e;
          skipped.push({ ...ref, code: e.code });
        }
      }
      registry.partial(id, { done: items.length + skipped.length, total: refs.length });
      if (!registry.progress(id, { done: 1 + items.length + skipped.length })) return;
    }
    registry.progress(id, { done: refs.length + 1, step: 'finish' });
    if (stop()) return;
    await finishRun(db, record.id, items.length);
    registry.finish(id, { run_id: record.id, batch, n_tests: items.length, items, skipped });
  } catch (e) {
    logger.error('Revalidation job failed:', (e && e.code) || (e && e.name));
    registry.fail(id, 'REVALIDATION_FAILED');
  }
}

function register(app, { getReadonly = () => null, getPool = () => null, logger = console, version } = {}) {
  const parse = express.json({ limit: '16kb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });
  app.post('/api/revalidate', body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const no = (status, code, error) => res.status(status).json({ success: false, code, error });
    const owner = req.user && typeof req.user.email === 'string' ? req.user.email : null;
    if (!owner) return no(403, 'NO_USER', 'Jobs need a signed-in user.');
    let read;
    try { read = readBody(req.body); } catch (e) {
      if (e && e.code === 'invalid') return no(400, 'BAD_REVALIDATION', e.message);
      logger.error('Revalidation start failed:', (e && e.code) || (e && e.name));
      return no(500, 'REVALIDATION_FAILED', 'Could not start the revalidation.');
    }
    const db = getReadonly(), pool = getPool();
    if (!db || !pool) return no(503, 'NO_DATABASE', 'The database is not available.');
    let busy, held = false;
    const release = () => { const n = (busy.get(read.batch) || 1) - 1; if (n > 0) busy.set(read.batch, n); else busy.delete(read.batch); };
    try {
      const batches = (await db.query(BATCHES_SQL)).rows.map((r) => r.batch).filter(validSuffix);
      if (!batches.includes(read.batch)) return no(404, 'NO_BATCH', 'This batch has no elements.');
      const registry = app.locals.jobs || (app.locals.jobs = createJobs());
      busy = app.locals.busyBatches || (app.locals.busyBatches = new Map());
      const id = registry.create({ owner, kind: 'revalidation', steps: JOB_STEPS, total: read.refs.length + 2 });
      req.auditDetails = { batch: read.batch, patterns: read.refs.length };
      busy.set(read.batch, (busy.get(read.batch) || 0) + 1); held = true;
      runRevalidation({ registry, id, db: pool, readDb: db, run: { algorithm: ALGORITHM, algo_version: ALGO_VERSION, run_by: owner }, batch: read.batch, refs: read.refs, opts: read.opts, logger, version })
        .catch((e) => { logger.error('Revalidation job failed:', (e && e.code) || (e && e.name)); registry.fail(id, 'REVALIDATION_FAILED'); })
        .finally(release);                                                // not awaited: the reply does not wait for the work
      held = false;
      res.status(202).json({ success: true, job_id: id });
    } catch (e) {
      if (held) release();
      if (e instanceof JobError && /^JOB_LIMIT/.test(e.code)) return no(429, 'TOO_MANY_JOBS', 'Too many jobs are running. Wait for one to finish or cancel it.');
      logger.error('Revalidation start failed:', (e && e.code) || (e && e.name));
      no(500, 'REVALIDATION_FAILED', 'Could not start the revalidation.');
    }
  });
}

module.exports = { MAX_PATTERNS, JOB_STEPS, readBody, runRevalidation, register };
