// VibeRounds Pattern Analytics: POST /api/import/fhir (row B1d).
// Order: sign-in gate and data:import permission (security.js), then the import password, and only then is the body read.
// One request is one transaction. Error answers and logs never hold record content.
// Row PJ8: the element view stays in that transaction (a batch is never stored without it, B11; it is a cheap CREATE VIEW). What is slow, the stored
// batch summaries (dictionary, missingness, lab flags; batch-summary.js refresh), runs after COMMIT as a job, so the reply does not wait. The reply
// carries summary_job (a job id, read with GET /api/jobs/:id; its step is the summary being calculated) or null when there is no signed-in user or
// no read-only pool: the summaries are then calculated on first use, as before. The job never changes the stored data and a failure leaves the import intact.
'use strict';

const crypto = require('crypto');
const express = require('express');
const t = require('./fhir-tables');
const { DEFS, mapResource, safeJson, cleanStr } = require('./fhir-map');
const { viewSql } = require('./cce');
const { createJobs, JobError } = require('./jobs');
const summaries = require('./batch-summary');

const PATH = '/api/import/fhir';
const ROWS = 500;   // rows per INSERT, far below the 65535 parameter limit
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());

// Fails closed without IMPORT_PASSWORD; 10 wrong passwords lock that address for 5 minutes.
function passwordLock(env) {
  const fails = new Map();
  return (req, res, next) => {
    const no = (status, code, error) => res.status(status).json({ success: false, code, error });
    if (!env.IMPORT_PASSWORD) return no(503, 'IMPORT_LOCKED', 'Imports are locked: set IMPORT_PASSWORD on the server and restart.');
    const f = fails.get(req.ip);
    if (f && f.until > Date.now()) return no(429, 'TOO_MANY', 'Too many wrong passwords. Try again in a few minutes.');
    const given = req.get('x-import-password');
    if (given && same(given, env.IMPORT_PASSWORD)) { fails.delete(req.ip); return next(); }
    const n = (f && !f.until ? f.n : 0) + 1;
    fails.set(req.ip, { n, until: n >= 10 ? Date.now() + 5 * 60 * 1000 : 0 });
    return no(401, 'IMPORT_PASSWORD_REQUIRED', given ? 'Wrong import password.' : 'Import password required.');
  };
}

// A Bundle, an array of resources or one resource -> the list of resources.
function resourcesOf(bundle) {
  const list = Array.isArray(bundle) ? bundle : bundle && bundle.resourceType === 'Bundle' ? bundle.entry : bundle && bundle.resourceType ? [bundle] : null;
  return Array.isArray(list) ? list.map((e) => (e && e.resource) || e).filter((r) => r && r.resourceType) : null;
}

function insertSql(key, suffix, rows) {
  const d = DEFS[key];
  let n = 0;
  const values = Array.from({ length: rows }, () => `(${d.cols.map(() => `$${++n}`).join(', ')}${d.ts ? ', NOW()' : ''})`);
  return `INSERT INTO ${d.tbl}_${suffix} (${d.cols.join(', ')}${d.ts ? ', imported_at' : ''}) VALUES ${values.join(', ')}
    ON CONFLICT (fhir_resource_id) DO UPDATE SET ${d.upd.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}${d.ts ? ', imported_at = NOW()' : ''}`;
}

async function load(client, suffix, batchId, resources) {
  const counts = { skipped: 0 };
  const byKey = new Map();
  resources.forEach((r, i) => {
    const id = cleanStr(r.id) || `unknown_${crypto.randomUUID()}_${i}`;
    let m = null;
    try { m = mapResource(r, id, safeJson(r), batchId); } catch { counts.skipped++; return; }
    if (!m) return;                                     // a resource type the app does not store
    if (!byKey.has(m[0])) byKey.set(m[0], new Map());
    byKey.get(m[0]).set(id, { values: m[1], counter: m[2] });   // a repeated id keeps its last version
  });
  for (const [key, map] of byKey) {
    const rows = [...map.values()];
    for (let i = 0; i < rows.length; i += ROWS) {
      const part = rows.slice(i, i + ROWS);
      const stored = () => part.forEach((p) => { counts[p.counter] = (counts[p.counter] || 0) + 1; });
      await client.query('SAVEPOINT part');
      try {
        await client.query(insertSql(key, suffix, part.length), part.flatMap((p) => p.values));
        stored();
      } catch {
        // one bad row: redo this part row by row, so only the bad ones are skipped
        await client.query('ROLLBACK TO SAVEPOINT part');
        for (const p of part) {
          await client.query('SAVEPOINT one');
          try { await client.query(insertSql(key, suffix, 1), p.values); counts[p.counter] = (counts[p.counter] || 0) + 1; }
          catch { await client.query('ROLLBACK TO SAVEPOINT one'); counts.skipped++; }
        }
      }
      await client.query('RELEASE SAVEPOINT part');
    }
  }
  return counts;
}

// One summary kind at a time: progress between kinds, a cancel stops before the next one. The batch is marked busy (app.locals.busyBatches),
// so a population delete is refused while this runs (PP6).
async function runSummaryJob({ registry, id, readDb, pool, suffix, busy, logger }) {
  busy.set(suffix, (busy.get(suffix) || 0) + 1);
  try {
    const kinds = summaries.COMPUTED;
    for (let i = 0; i < kinds.length; i++) {
      if (registry.shouldStop(id)) return;
      registry.progress(id, { done: i, step: kinds[i] });
      await summaries.refresh(readDb, pool, suffix, [kinds[i]]);
      await new Promise((resolve) => setImmediate(resolve));   // let other requests in between
    }
    registry.finish(id, { batch: suffix, refreshed: kinds.length });
  } catch (e) {
    logger.error('Batch summary job failed:', e.code || e.name);   // the message can quote record values
    registry.fail(id, 'SUMMARY_FAILED');
  } finally {
    const n = (busy.get(suffix) || 1) - 1;
    if (n > 0) busy.set(suffix, n); else busy.delete(suffix);
  }
}

function register(app, { getPool = () => null, getReadonly = () => null, env = process.env, logger = console } = {}) {
  const parse = express.json({ limit: env.IMPORT_MAX_BYTES || '16mb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large: send smaller parts.' : 'The request is not valid JSON.' });
  });

  app.post(PATH, passwordLock(env), body, async (req, res) => {
    const { batchId, bundle, attested } = req.body || {};
    const no = (status, code, error) => res.status(status).json({ success: false, code, error });
    const suffix = typeof batchId === 'string' ? t.sanitizeBatchId(batchId) : '';
    if (!t.validSuffix(suffix)) return no(400, 'BAD_BATCH', `batchId must contain letters or digits and be at most ${t.MAX_SUFFIX} characters.`);
    if (t.isReservedSuffix(suffix)) return no(403, 'BATCH_RESERVED', 'The batch name emr (and emr_<number>) belongs to the EMR feed.');
    // PD-17: a hard gate, not a banner
    if (attested !== true) return no(400, 'ATTESTATION_REQUIRED', 'Confirm the data-use statement (only de-identified, ethically approved and legally permitted data) and send attested:true.');
    const resources = resourcesOf(bundle);
    if (!resources || !resources.length) return no(400, 'BAD_BUNDLE', 'Send a FHIR Bundle, an array of resources or one resource.');
    const pool = getPool();
    if (!pool) return no(503, 'NO_DATABASE', 'The database is not available.');
    let client;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['import:' + suffix]);
      for (const sql of t.ddlFor(suffix)) await client.query(sql);
      const imported = await load(client, suffix, batchId.slice(0, 255), resources);
      // Same transaction: a batch is never stored without its element view (row B11).
      await client.query(viewSql(suffix));
      await client.query('COMMIT');
      let summaryJob = null;   // after the COMMIT: nothing here can undo the import
      try {
        const owner = req.user && typeof req.user.email === 'string' ? req.user.email : null, readDb = getReadonly();
        if (owner && readDb) {
          const registry = app.locals.jobs || (app.locals.jobs = createJobs());
          const busy = app.locals.busyBatches || (app.locals.busyBatches = new Map());
          summaryJob = registry.create({ owner, kind: 'batch-summary', steps: summaries.COMPUTED, total: summaries.COMPUTED.length });
          runSummaryJob({ registry, id: summaryJob, readDb, pool, suffix, busy, logger });   // not awaited
        }
      } catch (e) {
        summaryJob = null;
        if (!(e instanceof JobError)) logger.error('Batch summary job not started:', e.code || e.name);
      }
      res.json({ success: true, batchSuffix: suffix, imported, summary_job: summaryJob });
    } catch (e) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      logger.error('Import failed:', e.code || e.name);   // the message can quote record values, so it is not logged
      no(500, 'IMPORT_FAILED', 'Import failed. Nothing from this request was stored.');
    } finally {
      if (client) client.release();
    }
  });
}

module.exports = { PATH, register, resourcesOf, insertSql, runSummaryJob };
