// VibeRounds Pattern Analytics: the element dictionary of one batch (row B8b, plan 8 and 10).
// GET /api/elements/batches and GET /api/elements?batch=. Sign-in and audit come from security.js.
// Read-only pool only. Counts and code labels only, never a patient id, a value or a source reference.
'use strict';

const { validSuffix } = require('./fhir-tables');
const { missingness } = require('./cce-quality');
const { labFlags, SEED_NOTE } = require('./cce-flags');
const { attach } = require('./perf');

const LIMIT = 2000;   // dictionary rows per answer; `truncated` says when there are more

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

  route('/api/elements', async (req, res, db) => {
    const batch = req.query.batch, timed = res.locals.timed;
    if (!validSuffix(batch)) return res.status(400).json({ success: false, code: 'BAD_BATCH', error: 'Choose a valid batch.' });
    if (!(await batchesOf(db, timed)).includes(batch)) return res.status(404).json({ success: false, code: 'NO_BATCH', error: 'This batch has no elements.' });
    const { rows } = await timed('dictionary', () => db.query(dictionarySql(batch)));
    const labs = await timed('lab_flags', () => labFlags(db, batch));
    const elements = rows.slice(0, LIMIT).map((e) => ({ ...e, ...(e.resource === 'Observation' && labs.get(`${e.system}\n${e.code}`)) }));
    res.json({ success: true, batch, demo_range_note: SEED_NOTE, elements, truncated: rows.length > LIMIT, missingness: await timed('missingness', () => missingness(db, batch)) });
  });
}

module.exports = { LIMIT, BATCHES_SQL, dictionarySql, register };
