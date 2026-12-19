// VibeRounds Pattern Analytics: discovery run routes, part 1 (row C12c, plan section 10, TRACKER rule 10).
// POST /api/discover: body { batch, kinds, params, targets, scope }. Starts ONE discovery run as a job (run.js runDiscovery) and answers 202 with { success, job_id } at once; the masked result comes from GET /api/jobs/:id.
// - batch: one batch id that has elements. kinds: a list of kinds of run.js (association, sequence, temporal, rate, unexpected, rare, outlier, cascade). params: one block per kind; readRunParams refuses typos, bad values and a missing data-specific setting (temporal.unit, outlier.kind, outlier.unit).
// - targets: what is compared is not a threshold. temporal: [{ anchor, lab }], numeric (row O6f): [{ anchor, a, b }] (two labs and an anchor; params.numeric needs unit_a and unit_b), rate: [{ anchor, event }] (elements { system, code }), outlier: { lab } for kind 'value' or { from, to } for kind 'interval'. A kind that needs targets without them is refused; targets for a kind that is not in the run are refused.
// - scope: optional, { mode: 'all' } or { mode: 'groups', groups: [[element, ...], ...] } for the pair kinds.
// Row O5c: the cascade kind runs through this route as it is (params.cascade: thresholds, optional gaps, mode 'conditions', 'observations' or 'mixed', read by readRunParams; no targets: a targets.cascade is refused). Code groups pair elements, so a run of the cascade kind alone with scope groups is refused (BAD_RUN); with other kinds the groups apply to those kinds. The audit entry stays batch, kinds and demo_values (the mode is a parameter and is not kept).
// POST /api/discover/records answers 400 NO_DRILLDOWN for kind cascade, before anything is read: a cascade is a pattern of steps, its patients' steps stay inside the run (counts only).
// Permission patterns:run and the audit rule pattern.run come from security.js. The audit entry keeps the batch, the kinds and demo_values (req.auditDetails), never the parameters, targets or scope. The run is read on the READ-ONLY pool; only the run record is written (owner pool).
// busy map: the batch counts as busy while the job runs, so populations-routes cannot delete its tables under it. The job is not awaited. 429 at the job limit. The result never holds a patient id: the masked results of run.js are counts only (outlier ids stay inside the job).
// Row C12d (part 2), read-only: GET /api/runs?limit=n (the stored run records, newest first, with who ran each; limit 1 to 100, default 20) and GET /api/runs/:id (one stored record: batches, dataset version, parameters, n_tests, times, run_by).
// A record holds no result: the masked results live only in the job. Permission app:access (the gate). Read on the owner pool (pa_run). Audit rules run.list and run.view (security.js): the run id and counts only, never the parameters.
// Row C14d (part 3), read-only: POST /api/discover/records, body { batch, pair: { a, b }, kind, params (the block set the pair was found with, checked like /api/discover), limit? (1 to 50, default 20) }.
// ONE capped statement (drill.js sampleRefs) on the READ-ONLY pool, synchronous. Answer { success, kind, cap, refs: [{ resource, source_ref }] }: a resource type and the record's own reference, never a patient id, a date or a value.
// 400 SMALL_CELL when any patient cell of the pair is under 5 (PD-10; no reference is read), 400 NO_DRILLDOWN for temporal, rate and outlier (counts only), 400 BAD_RECORDS for anything unreadable, 404 NO_BATCH. Permission patterns:run (the /api/discover prefix); audit rule pattern.records: batch, kind and counts only, never the refs, pair or parameters.
'use strict';
const express = require('express');
const { validSuffix } = require('./fhir-tables');
const { BATCHES_SQL } = require('./elements-routes');
const { createJobs, JobError } = require('./jobs');
const { readRunParams, runDiscovery, discoveryTotal, JOB_STEPS, listRuns, getRun, MAX_RUNS } = require('./run');
const { makeRunSource } = require('./run-source');
const { sampleRefs, MAX_LIMIT } = require('./drill');

const ALGORITHM = 'pattern-discovery', ALGO_VERSION = '1';
const MAX_TARGETS = 50, MAX_GROUPS = 50, MAX_GROUP = 200, MAX_TEXT = 200;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '' && x.length <= MAX_TEXT;
const bad = (msg) => { const e = new Error(msg); e.code = 'invalid'; throw e; };
const element = (e, who) => {
  if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`${who} needs a system and a code`);
  if (Object.keys(e).some((k) => k !== 'system' && k !== 'code')) bad(`${who} may only hold system and code`);
  return { system: e.system, code: e.code };
};
const list = (x, who) => {
  if (!Array.isArray(x) || x.length === 0) bad(`${who} must be a list with at least one entry`);
  if (x.length > MAX_TARGETS) bad(`${who} may hold at most ${MAX_TARGETS} entries`);
  return x;
};

// readTargets(kinds, targets): the checked targets, or an invalid error (code 'invalid') with a plain reason.
function readTargets(kinds, targets, params) {
  const t = targets === undefined || targets === null ? {} : targets;
  if (!isObj(t)) bad('targets must be an object');
  const need = { temporal: 'temporal', numeric: 'numeric', rate: 'rate', outlier: 'outlier' };
  for (const k of Object.keys(t)) {
    if (!need[k]) bad(`targets.${k} is not a target list`);
    if (!kinds.includes(k)) bad(`targets.${k} is given but ${k} is not in this run's kinds`);
  }
  const out = {};
  if (kinds.includes('temporal')) out.temporal = list(t.temporal, 'targets.temporal').map((x, i) => {
    if (!isObj(x)) bad(`targets.temporal[${i}] must be { anchor, lab }`);
    return { anchor: element(x.anchor, `targets.temporal[${i}].anchor`), lab: element(x.lab, `targets.temporal[${i}].lab`) };
  });
  if (kinds.includes('numeric')) out.numeric = list(t.numeric, 'targets.numeric').map((x, i) => {
    if (!isObj(x)) bad(`targets.numeric[${i}] must be { anchor, a, b }`);
    return { anchor: element(x.anchor, `targets.numeric[${i}].anchor`), a: element(x.a, `targets.numeric[${i}].a`), b: element(x.b, `targets.numeric[${i}].b`) };
  });
  if (kinds.includes('rate')) out.rate = list(t.rate, 'targets.rate').map((x, i) => {
    if (!isObj(x)) bad(`targets.rate[${i}] must be { anchor, event }`);
    return { anchor: element(x.anchor, `targets.rate[${i}].anchor`), event: element(x.event, `targets.rate[${i}].event`) };
  });
  if (kinds.includes('outlier')) {
    const o = t.outlier;
    if (!isObj(o)) bad('targets.outlier is required for the outlier kind: { lab } or { from, to }');
    out.outlier = params.outlier.kind === 'value' ? { lab: element(o.lab, 'targets.outlier.lab') } : { from: element(o.from, 'targets.outlier.from'), to: element(o.to, 'targets.outlier.to') };
  }
  return out;
}

function readScope(scope) {
  if (scope === undefined || scope === null) return undefined;
  if (!isObj(scope) || !['all', 'groups'].includes(scope.mode)) bad('scope.mode must be "all" or "groups"');
  if (scope.mode === 'all') return { mode: 'all' };
  if (!Array.isArray(scope.groups) || scope.groups.length === 0 || scope.groups.length > MAX_GROUPS) bad(`scope.groups must be a list of 1 to ${MAX_GROUPS} groups`);
  return { mode: 'groups', groups: scope.groups.map((g, i) => {
    if (!Array.isArray(g) || g.length < 2 || g.length > MAX_GROUP) bad(`scope.groups[${i}] must list 2 to ${MAX_GROUP} elements`);
    return g.map((e, j) => element(e, `scope.groups[${i}][${j}]`));
  }) };
}

function register(app, { getReadonly = () => null, getPool = () => null, logger = console, version } = {}) {
  const parse = express.json({ limit: '64kb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });
  app.post('/api/discover/records', body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const no = (status, code, error) => res.status(status).json({ success: false, code, error });
    const b = isObj(req.body) ? req.body : {};
    if (!validSuffix(b.batch)) return no(400, 'BAD_BATCH', 'Choose a valid batch.');
    if (b.kind === 'cascade') return no(400, 'NO_DRILLDOWN', 'A cascade shows counts only; the steps of its patients stay inside the run.');
    let pair, kind, limit;
    try {
      if (!isObj(b.pair)) bad('pair must be { a, b }');
      if (Object.keys(b.pair).some((k) => k !== 'a' && k !== 'b')) bad('pair may only hold a and b');
      pair = { a: element(b.pair.a, 'pair.a'), b: element(b.pair.b, 'pair.b') };
      kind = b.kind;
      if (typeof kind !== 'string') bad('kind must be text');
      if (['association', 'sequence', 'unexpected', 'rare'].includes(kind)) readRunParams([kind], b.params);   // the same checks as a run: typos and bad values are refused
      limit = b.limit === undefined ? undefined : b.limit;
      if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)) bad(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
    } catch (e) {
      if (e && e.code === 'invalid') return no(400, 'BAD_RECORDS', e.message);
      logger.error('Source records failed:', (e && e.code) || (e && e.name));
      return no(500, 'RECORDS_FAILED', 'Could not read the source records.');
    }
    if (!['association', 'sequence', 'unexpected', 'rare'].includes(kind)) {
      if (['temporal', 'numeric', 'rate', 'outlier'].includes(kind)) return no(400, 'NO_DRILLDOWN', 'This kind shows counts only; it has no source records.');
      return no(400, 'BAD_RECORDS', 'kind must be association, sequence, unexpected or rare');
    }
    const db = getReadonly();
    if (!db) return no(503, 'NO_DATABASE', 'The database is not available.');
    try {
      const batches = (await db.query(BATCHES_SQL)).rows.map((r) => r.batch).filter(validSuffix);
      if (!batches.includes(b.batch)) return no(404, 'NO_BATCH', 'This batch has no elements.');
      const out = await sampleRefs(db, b.batch, pair, { kind, limit });
      req.auditDetails = { batch: b.batch, kind, refs: out.refs.length };
      res.json({ success: true, kind: out.kind, cap: out.cap, refs: out.refs });
    } catch (e) {
      if (e && e.code === 'small_cell') { req.auditDetails = { batch: b.batch, kind, refs: 0, refused: 'small_cell' }; return no(400, 'SMALL_CELL', e.message); }
      if (e && e.code === 'invalid') return no(400, 'BAD_RECORDS', e.message);
      logger.error('Source records failed:', (e && e.code) || (e && e.name));
      no(500, 'RECORDS_FAILED', 'Could not read the source records.');
    }
  });
  app.post('/api/discover', body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const no = (status, code, error) => res.status(status).json({ success: false, code, error });
    const owner = req.user && typeof req.user.email === 'string' ? req.user.email : null;
    if (!owner) return no(403, 'NO_USER', 'Jobs need a signed-in user.');
    const b = isObj(req.body) ? req.body : {};
    if (!validSuffix(b.batch)) return no(400, 'BAD_BATCH', 'Choose a valid batch.');
    let read, targets, scope;
    try {
      read = readRunParams(b.kinds, b.params);
      targets = readTargets(read.kinds, b.targets, read.params);
      scope = readScope(b.scope);
      if (scope && scope.mode === 'groups' && read.kinds.every((k) => k === 'cascade')) bad('scope groups pair elements; the cascade kind has no pairs (use params.cascade.mode)');
    } catch (e) {
      if (e && e.code === 'invalid') return no(400, 'BAD_RUN', e.message);
      logger.error('Discovery start failed:', (e && e.code) || (e && e.name));
      return no(500, 'DISCOVERY_FAILED', 'Could not start the discovery run.');
    }
    const db = getReadonly(), pool = getPool();
    if (!db || !pool) return no(503, 'NO_DATABASE', 'The database is not available.');
    let registry, busy, id = null, held = false;
    try {
      const batches = (await db.query(BATCHES_SQL)).rows.map((r) => r.batch).filter(validSuffix);
      if (!batches.includes(b.batch)) return no(404, 'NO_BATCH', 'This batch has no elements.');
      registry = app.locals.jobs || (app.locals.jobs = createJobs());
      busy = app.locals.busyBatches || (app.locals.busyBatches = new Map());
      id = registry.create({ owner, kind: 'discovery', steps: JOB_STEPS, total: discoveryTotal(read) });
      const source = makeRunSource(db, b.batch, { outlier: targets.outlier });
      req.auditDetails = { batch: b.batch, kinds: read.kinds, demo_values: read.demo_values };
      busy.set(b.batch, (busy.get(b.batch) || 0) + 1); held = true;     // populations-routes busy(): a delete must not drop the tables under a running job
      const release = () => { const n = (busy.get(b.batch) || 1) - 1; if (n > 0) busy.set(b.batch, n); else busy.delete(b.batch); };
      runDiscovery({ registry, id, db: pool, readDb: db, version, run: { batches: [b.batch], algorithm: ALGORITHM, algo_version: ALGO_VERSION, run_by: owner }, params: read, source, targets, scope, logger })
        .catch((e) => { logger.error('Discovery job failed:', (e && e.code) || (e && e.name)); registry.fail(id, 'DISCOVERY_FAILED'); })
        .finally(release);                                                // not awaited: the reply does not wait for the work
      held = false;
      res.status(202).json({ success: true, job_id: id });
    } catch (e) {
      if (held) { const n = (busy.get(b.batch) || 1) - 1; if (n > 0) busy.set(b.batch, n); else busy.delete(b.batch); }
      if (e instanceof JobError && /^JOB_LIMIT/.test(e.code)) return no(429, 'TOO_MANY_JOBS', 'Too many jobs are running. Wait for one to finish or cancel it.');
      logger.error('Discovery start failed:', (e && e.code) || (e && e.name));
      no(500, 'DISCOVERY_FAILED', 'Could not start the discovery run.');
    }
  });
}

function registerRuns(app, { getPool = () => null, logger = console } = {}) {
  const no = (res, status, code, error) => res.status(status).json({ success: false, code, error });
  app.get('/api/runs', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const raw = req.query.limit, extra = Object.keys(req.query).filter((k) => k !== 'limit');
    if (extra.length || Array.isArray(raw) || (raw !== undefined && !/^[0-9]{1,4}$/.test(raw))) return no(res, 400, 'BAD_LIMIT', `limit must be a whole number from 1 to ${MAX_RUNS}.`);
    const limit = raw === undefined ? undefined : Number(raw);
    if (limit !== undefined && (limit < 1 || limit > MAX_RUNS)) return no(res, 400, 'BAD_LIMIT', `limit must be a whole number from 1 to ${MAX_RUNS}.`);
    const db = getPool();
    if (!db) return no(res, 503, 'NO_DATABASE', 'The database is not available.');
    try {
      const runs = await listRuns(db, { limit });
      req.auditDetails = { count: runs.length };
      res.json({ success: true, runs });
    } catch (e) {
      logger.error('Run list failed:', (e && e.code) || (e && e.name));
      no(res, 500, 'RUN_FAILED', 'Could not read the runs.');
    }
  });
  app.get('/api/runs/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!/^[1-9][0-9]{0,17}$/.test(req.params.id)) return no(res, 404, 'NO_RUN', 'That run does not exist.');
    const db = getPool();
    if (!db) return no(res, 503, 'NO_DATABASE', 'The database is not available.');
    try {
      const run = await getRun(db, req.params.id);
      if (!run) return no(res, 404, 'NO_RUN', 'That run does not exist.');
      req.auditDetails = { run_id: run.id, finished: run.finished };
      res.json({ success: true, run });
    } catch (e) {
      logger.error('Run read failed:', (e && e.code) || (e && e.name));
      no(res, 500, 'RUN_FAILED', 'Could not read the run.');
    }
  });
}

module.exports = { registerRuns, ALGORITHM, ALGO_VERSION, readTargets, readScope, register };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const el = (code) => ({ system: 'S', code });
  const P = readRunParams(['temporal', 'outlier'], { temporal: { unit: 'mg' }, outlier: { kind: 'value', unit: 'mg' } }).params;
  const t = readTargets(['temporal', 'outlier'], { temporal: [{ anchor: el('a'), lab: el('l') }], outlier: { lab: el('l') } }, P);
  assert.deepStrictEqual([t.temporal.length, Object.keys(t.outlier)], [1, ['lab']]);
  assert.throws(() => readTargets(['temporal'], {}, P), /targets.temporal/);
  assert.throws(() => readTargets(['association'], { rate: [] }, {}), /not in this run/);
  assert.throws(() => readTargets(['association'], { oops: 1 }, {}), /not a target list/);
  assert.throws(() => readScope({ mode: 'x' }), /scope.mode/);
  assert.strictEqual(readScope(undefined), undefined);
  console.log('discover-routes.js self-test ok');
}
