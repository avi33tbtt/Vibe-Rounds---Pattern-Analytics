// VibeRounds Pattern Analytics: the element dictionary of one batch (row B8b, plan 8 and 10).
// GET /api/elements/batches and GET /api/elements?batch=. Sign-in and audit come from security.js.
// Read-only pool only. Counts and code labels only, never a patient id, a value or a source reference.
// Row PF9: each part is served from its stored summary (batch-summary.js) when the summary was calculated from the current dataset
// hash; otherwise, or if the summary cannot be read, the live query answers. Every answer says `cached` and `computed_at`.
'use strict';

const { validSuffix } = require('./fhir-tables');
const { missingness, datasetVersion } = require('./cce-quality');
const { fresh } = require('./batch-summary');
const { labScan, labEntries, SEED_NOTE } = require('./cce-flags');
const { attach } = require('./perf');

const LIMIT = 2000;   // dictionary rows per answer; `truncated` says when there are more
const CASES_DEFAULT = 100, CASES_MAX = 500;   // case ids per page of the drill-down

const BATCHES_SQL = `SELECT substr(c.relname, 5) AS batch FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'v' AND left(c.relname, 4) = 'cce_' ORDER BY c.relname COLLATE "C"`;

// One row per resource type, code system and code.
function dictionarySql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `SELECT resource, system, code, min(display) AS display, count(*)::int AS count, count(DISTINCT patient)::int AS patients,
  COALESCE(array_agg(DISTINCT t_kind) FILTER (WHERE t IS NOT NULL), '{}') AS time_kinds,
  COALESCE(array_agg(DISTINCT t_precision) FILTER (WHERE t_precision IS NOT NULL), '{}') AS precisions
FROM cce_${batch} GROUP BY resource, system, code
ORDER BY count DESC, resource COLLATE "C", system COLLATE "C", code COLLATE "C" LIMIT ${LIMIT + 1}`;
}

// Drill-down: the distinct case ids (patients) that have one element, in byte order so the pages are stable.
// Owner's signed-in session only (elements.view is audited with its query string). One extra row is read to know whether there is a next page.
function casesSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `SELECT DISTINCT patient AS case_id FROM cce_${batch}
WHERE resource = $1 AND system = $2 AND code = $3 AND NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'
ORDER BY patient COLLATE "C" LIMIT $4::int OFFSET $5::int`;
}
const oneText = (v) => (typeof v === 'string' && v !== '' && v.length <= 500 ? v : null);
const wholeNum = (v, dflt, min, max) => {
  if (v === undefined) return dflt;
  if (typeof v !== 'string' || !/^\d{1,9}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
};

function register(app, { getReadonly = () => null, logger = console } = {}) {
  const route = (path, handler) => app.get(path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.locals.timed = attach(res, { logger, route: path });   // PF1: step times in Server-Timing and the log, never record values
    const db = getReadonly();
    if (!db) return res.status(503).json({ success: false, code: 'NO_DATABASE', error: 'The database is not available.' });
    try {
      await handler(req, res, db);
    } catch (e) {
      // The message can quote record values, so only the database error code and the names of the table, column and routine are kept.
      const where = [e.code || e.name, e.routine, e.table, e.column].filter(Boolean).join(' ');
      logger.error('Elements failed:', where);
      res.status(500).json({ success: false, code: 'ELEMENTS_FAILED', error: 'Could not read the elements.', db_code: String(e.code || e.name || '').slice(0, 20) });
    }
  });
  const batchesOf = async (db, timed) => (await timed('batches', () => db.query(BATCHES_SQL))).rows.map((r) => r.batch).filter(validSuffix);

  route('/api/elements/batches', async (req, res, db) => {
    res.json({ success: true, batches: await batchesOf(db, res.locals.timed) });
  });

  // The stored summary of one kind, only when its dataset hash is the current one (never a stale one); null means: answer live.
  const stored = async (res, db, batch, kind) => {
    try {
      const { hash } = await res.locals.timed('dataset_hash', () => datasetVersion(db, batch));
      return await res.locals.timed('summary', () => fresh(db, batch, kind, hash));
    } catch (e) {
      logger.warn('Stored summary not used:', [e.code || e.name, e.routine, e.table].filter(Boolean).join(' '));
      return null;
    }
  };
  const when = (row) => ({ cached: !!row, computed_at: row ? row.computed_at : null });

  // The batch must be a checked suffix and exist; answers the error itself and returns null otherwise. Nothing reaches SQL text before this passes.
  const checked = async (req, res, db) => {
    const batch = req.query.batch;
    if (!validSuffix(batch)) { res.status(400).json({ success: false, code: 'BAD_BATCH', error: 'Choose a valid batch.' }); return null; }
    if (!(await batchesOf(db, res.locals.timed)).includes(batch)) { res.status(404).json({ success: false, code: 'NO_BATCH', error: 'This batch has no elements.' }); return null; }
    return batch;
  };

  // Row PF3: the answer is built in parts so a screen can show the dictionary at once and ask for the slow parts after.
  // Row PF5c: `parts=dictionary` is required here. Lab flags and missingness have their own routes; there is no whole answer.
  route('/api/elements', async (req, res, db) => {
    const timed = res.locals.timed, parts = req.query.parts;
    if (parts !== 'dictionary') return res.status(400).json({ success: false, code: 'BAD_PARTS', error: 'Ask for parts=dictionary. Lab flags and missingness are separate routes.' });
    const batch = await checked(req, res, db);
    if (!batch) return;
    const row = await stored(res, db, batch, 'dictionary');
    if (row) return res.json({ success: true, batch, parts: ['dictionary'], elements: row.payload.elements, truncated: row.payload.truncated, ...when(row) });
    const { rows } = await timed('dictionary', () => db.query(dictionarySql(batch)));
    res.json({ success: true, batch, parts: ['dictionary'], elements: rows.slice(0, LIMIT), truncated: rows.length > LIMIT, ...when(null) });
  });

  // Row: drill-down from one dictionary row to its case ids. Read-only pool, checked batch, codes travel as values.
  route('/api/elements/cases', async (req, res, db) => {
    const { resource, system, code } = req.query;
    const limit = wholeNum(req.query.limit, CASES_DEFAULT, 1, CASES_MAX), offset = wholeNum(req.query.offset, 0, 0, 1e9);
    if (!oneText(resource) || !oneText(system) || !oneText(code) || limit === null || offset === null) {
      return res.status(400).json({ success: false, code: 'BAD_ELEMENT', error: `Give resource, system and code, and a limit from 1 to ${CASES_MAX}.` });
    }
    const batch = await checked(req, res, db);
    if (!batch) return;
    const { rows } = await res.locals.timed('cases', () => db.query(casesSql(batch), [resource, system, code, limit + 1, offset]));
    res.json({ success: true, batch, resource, system, code, cases: rows.slice(0, limit).map((r) => r.case_id), offset, limit, has_more: rows.length > limit });
  });

  // One entry per lab element: its flag counts and where each range came from. A screen joins it to the dictionary by system and code.
  route('/api/elements/labs', async (req, res, db) => {
    const batch = await checked(req, res, db);
    if (!batch) return;
    const row = await stored(res, db, batch, 'lab_flags');
    if (row) return res.json({ success: true, batch, demo_range_note: SEED_NOTE, labs: row.payload.labs, ...when(row) });
    res.json({ success: true, batch, demo_range_note: SEED_NOTE, labs: labEntries(await res.locals.timed('lab_flags', () => labScan(db, batch))), ...when(null) });
  });

  route('/api/elements/missingness', async (req, res, db) => {
    const batch = await checked(req, res, db);
    if (!batch) return;
    const row = await stored(res, db, batch, 'missingness');
    if (row) return res.json({ success: true, batch, missingness: row.payload.missingness, ...when(row) });
    res.json({ success: true, batch, missingness: await res.locals.timed('missingness', () => missingness(db, batch)), ...when(null) });
  });
}

module.exports = { LIMIT, CASES_DEFAULT, CASES_MAX, BATCHES_SQL, dictionarySql, casesSql, register };
