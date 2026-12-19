// VibeRounds Pattern Analytics: the element dictionary of one batch (row B8b, plan 8 and 10).
// GET /api/elements/batches and GET /api/elements?batch=. Sign-in and audit come from security.js.
// Read-only pool only. The dictionary, labs and missingness are counts and code labels only. The case-id list (/cases) and the timeline (/timeline, owner ask)
// do give patient ids, dates and values: signed-in session only, audited with the query string, never a source reference.
// Row PF9: each part is served from its stored summary (batch-summary.js) when the summary was calculated from the current dataset
// hash; otherwise, or if the summary cannot be read, the live query answers. Every answer says `cached` and `computed_at`.
'use strict';

const { validSuffix } = require('./fhir-tables');
const { missingness, datasetVersion } = require('./cce-quality');
const { fresh } = require('./batch-summary');
const { labScan, labEntries, SEED_NOTE } = require('./cce-flags');
const { attach } = require('./perf');
const { suggest: cascadeExamples } = require('./cascade-suggest');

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

// Drill-down: the distinct case ids (patients) that have the chosen elements, in byte order so the pages are stable.
// match 'all': a case must have every chosen element; 'any': at least one. Elements travel as three text arrays (values, never SQL text).
// Owner's signed-in session only (elements.view is audited with its query string). One extra row is read to know whether there is a next page.
const CASES_ELEMENTS_MAX = 20;
function casesSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `SELECT patient AS case_id FROM cce_${batch}
WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'
  AND (resource, system, code) IN (SELECT * FROM unnest($1::text[], $2::text[], $3::text[]))
GROUP BY patient HAVING count(DISTINCT (resource, system, code)) >= $6::int
ORDER BY patient COLLATE "C" LIMIT $4::int OFFSET $5::int`;
}
// Timeline (owner ask): every data point of 1 to 20 chosen cases, or only the chosen elements, oldest first. Duplicates are counted once (same patient, resource,
// code, time, value and unit; entered-in-error never merges; a row with no time or no code stays apart, as in cce-events.js) and say how many copies they were.
// At most TIMELINE_PER_CASE rows per case (the earliest by time); `total` says how many the case has. Values and dates, so the owner's signed-in session only, audited with its query string.
const TIMELINE_CASES_MAX = 20, TIMELINE_PER_CASE = 400;
function timelineSql(batch, selected) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `WITH g AS (
  SELECT patient AS case_id, resource, system, code, min(display) AS display, t, t_kind, t_precision, t_end, value_num, unit, value_code, status, count(*)::int AS copies
  FROM cce_${batch}
  WHERE patient = ANY($1::text[]) AND patient <> 'unknown'${selected ? '\n    AND (resource, system, code) IN (SELECT * FROM unnest($3::text[], $4::text[], $5::text[]))' : ''}
  GROUP BY patient, resource, system, code, t, t_kind, t_precision, t_end, value_num, unit, value_code, status, (CASE WHEN t IS NULL OR code IS NULL THEN source_ref END)
), r AS (
  SELECT g.*, row_number() OVER (PARTITION BY case_id ORDER BY t COLLATE "C" NULLS LAST, resource COLLATE "C", code COLLATE "C", status COLLATE "C", value_num) AS rn, (count(*) OVER (PARTITION BY case_id))::int AS total FROM g
)
SELECT * FROM r WHERE rn <= $2::int ORDER BY case_id COLLATE "C", rn`;
}
// The chosen case ids: `cases` is a JSON list of 1 to TIMELINE_CASES_MAX non-empty texts. Null when invalid.
function chosenCases(q) {
  if (typeof q.cases !== 'string' || q.cases.length > 20000) return null;
  let list;
  try { list = JSON.parse(q.cases); } catch (e) { return null; }
  if (!Array.isArray(list) || list.length < 1 || list.length > TIMELINE_CASES_MAX) return null;
  if (!list.every((c) => typeof c === 'string' && c.trim() !== '' && c.length <= 255)) return null;
  return [...new Set(list)];
}
const oneText = (v) => (typeof v === 'string' && v !== '' && v.length <= 500 ? v : null);
const wholeNum = (v, dflt, min, max) => {
  if (v === undefined) return dflt;
  if (typeof v !== 'string' || !/^\d{1,9}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
};
// The chosen elements: `elements` (a JSON list of { resource, system, code }) or the single resource, system and code of one row. Null when invalid.
function chosenElements(q) {
  let list;
  if (q.elements !== undefined) {
    if (typeof q.elements !== 'string' || q.elements.length > 20000) return null;
    try { list = JSON.parse(q.elements); } catch (e) { return null; }
    if (!Array.isArray(list) || list.length < 1 || list.length > CASES_ELEMENTS_MAX) return null;
  } else list = [{ resource: q.resource, system: q.system, code: q.code }];
  const seen = new Set(), out = [];
  for (const e of list) {
    if (!e || typeof e !== 'object' || !oneText(e.resource) || !oneText(e.system) || !oneText(e.code)) return null;
    const key = JSON.stringify([e.resource, e.system, e.code]);
    if (!seen.has(key)) { seen.add(key); out.push({ resource: e.resource, system: e.system, code: e.code }); }
  }
  return out;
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

  // Drill-down from one or more dictionary rows to the case ids that have them. Read-only pool, checked batch, elements travel as values.
  route('/api/elements/cases', async (req, res, db) => {
    const els = chosenElements(req.query), match = req.query.match === undefined ? 'all' : req.query.match;
    const limit = wholeNum(req.query.limit, CASES_DEFAULT, 1, CASES_MAX), offset = wholeNum(req.query.offset, 0, 0, 1e9);
    if (!els || !['all', 'any'].includes(match) || limit === null || offset === null) {
      return res.status(400).json({ success: false, code: 'BAD_ELEMENT', error: `Give 1 to ${CASES_ELEMENTS_MAX} elements (resource, system, code), match all or any, and a limit from 1 to ${CASES_MAX}.` });
    }
    const batch = await checked(req, res, db);
    if (!batch) return;
    const params = [els.map((e) => e.resource), els.map((e) => e.system), els.map((e) => e.code), limit + 1, offset, match === 'all' ? els.length : 1];
    const { rows } = await res.locals.timed('cases', () => db.query(casesSql(batch), params));
    res.json({ success: true, batch, elements: els, match, cases: rows.slice(0, limit).map((r) => r.case_id), offset, limit, has_more: rows.length > limit });
  });

  // Timeline of the chosen cases. Without `elements`: all data points of each case. With `elements` (1 to 20 of resource, system, code): only those.
  route('/api/elements/timeline', async (req, res, db) => {
    const ids = chosenCases(req.query), selected = req.query.elements !== undefined, els = selected ? chosenElements(req.query) : [];
    if (!ids || !els) return res.status(400).json({ success: false, code: 'BAD_TIMELINE', error: `Give 1 to ${TIMELINE_CASES_MAX} case ids (a JSON list) and, to see only some data points, 1 to ${CASES_ELEMENTS_MAX} elements.` });
    const batch = await checked(req, res, db);
    if (!batch) return;
    const params = [ids, TIMELINE_PER_CASE];
    if (selected) params.push(els.map((e) => e.resource), els.map((e) => e.system), els.map((e) => e.code));
    const { rows } = await res.locals.timed('timeline', () => db.query(timelineSql(batch, selected), params));
    const per = new Map(ids.map((c) => [c, { case_id: c, total: 0, shown: 0, undated: 0 }]));
    const events = rows.map((r) => {
      const c = per.get(r.case_id);
      if (c) { c.total = r.total; c.shown += 1; if (r.t === null) c.undated += 1; }
      return { case_id: r.case_id, resource: r.resource, system: r.system, code: r.code, display: r.display, t: r.t, t_end: r.t_end, t_kind: r.t_kind, t_precision: r.t_precision,
        value: r.value_num === null ? null : Number(r.value_num), unit: r.unit, value_code: r.value_code, status: r.status, copies: r.copies };
    });
    res.json({ success: true, batch, mode: selected ? 'selected' : 'all', elements: selected ? els : null, per_case_limit: TIMELINE_PER_CASE, cases: [...per.values()], events });
  });

  // Example hypotheses for Test Your Cascade, made from this batch's own most common ordered pairs (cascade-suggest.js): counts of 5 or more only.
  route('/api/elements/cascade-examples', async (req, res, db) => {
    const batch = await checked(req, res, db);
    if (!batch) return;
    const out = await res.locals.timed('cascade_examples', () => cascadeExamples(db, batch, req.query.random === '1' ? { random: true, skip: typeof req.query.skip === 'string' ? req.query.skip.slice(0, 400) : '' } : undefined));
    res.json({ success: true, batch, ...out });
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

module.exports = { LIMIT, CASES_DEFAULT, CASES_MAX, CASES_ELEMENTS_MAX, TIMELINE_CASES_MAX, TIMELINE_PER_CASE, BATCHES_SQL, dictionarySql, casesSql, timelineSql, register };
