// Patient data explorer: part 1 (row OA1) GET /api/explorer/patients, the cases of one batch with a case id search, an element filter, a sort and paging;
// part 2 (row OA2) GET /api/explorer/patient?id=, one case's data points in groups (duplicates once, as in the elements timeline).
// Read-only pool only. A case is a de-identified id from cce_<batch>; no names. Counts are rows per resource type (duplicates are not collapsed here).
// Every route is permission-checked and audited with its query string (security.js: explorer.view). Run: node --test test/explorer-routes.test.js
'use strict';
const { validSuffix } = require('./fhir-tables');
const { BATCHES_SQL } = require('./elements-routes');
const { attach } = require('./perf');
const { resolveRange, judge } = require('./lab-ranges');
const { ageAt } = require('./cce-flags');

const PAGE_DEFAULT = 25, PAGE_MIN = 25, PAGE_MAX = 100, TEXT_MAX = 100;
// The sort names the owner may pick; each is a fixed SQL fragment, so user text never reaches the ORDER BY.
const SORTS = {
  case_id: 'case_id COLLATE "C"',
  case_id_desc: 'case_id COLLATE "C" DESC',
  points_desc: 'points DESC, case_id COLLATE "C"',
  points_asc: 'points ASC, case_id COLLATE "C"'
};

// Search text becomes a LIKE pattern with the wildcard characters escaped; it travels as a value.
const likeOf = (s) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

// One page of cases. $1 case id pattern ('' = all), $2 element pattern ('' = all; matched on code or display), $3 limit, $4 offset.
// The element filter only chooses the cases; the counts are still of all of a case's data points.
function patientsSql(batch, sort) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  if (!Object.prototype.hasOwnProperty.call(SORTS, sort)) throw new Error('Invalid sort');
  return `WITH c AS (
  SELECT patient, COALESCE(resource, 'unknown') AS resource, count(*)::int AS n FROM cce_${batch}
  WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'
    AND ($1::text = '' OR patient ILIKE $1::text ESCAPE '\\')
    AND ($2::text = '' OR patient IN (SELECT patient FROM cce_${batch} WHERE code ILIKE $2::text ESCAPE '\\' OR display ILIKE $2::text ESCAPE '\\'))
  GROUP BY patient, COALESCE(resource, 'unknown')
), p AS (
  SELECT patient AS case_id, sum(n)::int AS points, jsonb_object_agg(resource, n) AS by_resource FROM c GROUP BY patient
)
SELECT case_id, points, by_resource, (count(*) OVER ())::int AS total FROM p ORDER BY ${SORTS[sort]} LIMIT $3::int OFFSET $4::int`;
}
// Used only when a page past the end comes back empty, to still say the total.
function totalSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `SELECT count(DISTINCT patient)::int AS total FROM cce_${batch}
WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'
  AND ($1::text = '' OR patient ILIKE $1::text ESCAPE '\\')
  AND ($2::text = '' OR patient IN (SELECT patient FROM cce_${batch} WHERE code ILIKE $2::text ESCAPE '\\' OR display ILIKE $2::text ESCAPE '\\'))`;
}

// ---------------------------------------------------------------- one case (row OA2)
const GROUP_CAP = 200;   // data points shown per group; `total` says how many the group has and `truncated` that more exist
const GROUPS = ['conditions', 'medications', 'labs', 'procedures', 'encounters', 'allergies', 'other'];
const FAMILY_GROUP = { condition: 'conditions', medication: 'medications', observation: 'labs', procedure: 'procedures', encounter: 'encounters', allergy: 'allergies' };
const GROUP_CASE = Object.entries(FAMILY_GROUP).map(([f, g]) => `WHEN '${f}' THEN '${g}'`).join(' ');   // fixed words only, never input

// One case's data points, grouped by the view's `family`. Duplicates are counted once with the same rule as timelineSql (same patient, resource, code, time, value,
// unit and status; entered-in-error never merges; a row with no time or no code stays apart) and say how many copies they were. $1 case id, $2 cap per group.
// The reference range columns of the view travel with each row so a lab can be flagged; the patient's sex and birth date are only used for that.
function caseSql(batch) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  return `WITH g AS (
  SELECT patient AS case_id, resource, system, code, min(display) AS display, t, t_kind, t_precision, t_end, value_num, unit, value_code, status, min(family) AS family,
    min(ref_low) AS ref_low, max(ref_high) AS ref_high, min(ref_unit) AS ref_unit, min(source_flag) AS source_flag, count(*)::int AS copies
  FROM cce_${batch}
  WHERE patient = $1::text AND patient <> 'unknown'
  GROUP BY patient, resource, system, code, t, t_kind, t_precision, t_end, value_num, unit, value_code, status, (CASE WHEN t IS NULL OR code IS NULL THEN source_ref END)
), h AS (
  SELECT g.*, CASE g.family ${GROUP_CASE} ELSE 'other' END AS grp FROM g
), r AS (
  SELECT h.*, row_number() OVER (PARTITION BY grp ORDER BY t COLLATE "C" NULLS LAST, resource COLLATE "C", code COLLATE "C", status COLLATE "C", value_num) AS rn,
    (count(*) OVER (PARTITION BY grp))::int AS grp_total, (count(*) OVER ())::int AS total FROM h
)
SELECT r.*, p.gender, p.birth_date::text AS birth_date FROM r LEFT JOIN fhir_patient_${batch} p ON p.patient_id = r.case_id
WHERE r.rn <= $2::int ORDER BY array_position(ARRAY[${GROUPS.map((g) => `'${g}'`).join(',')}]::text[], r.grp), r.rn`;
}

// The flag and range of a numeric lab (same rule as cce-flags.js: stored range, then the interpretation flag, then the demo default for LOINC only).
const LOINC = 'http://loinc.org';
function labOf(r) {
  const range = resolveRange({ code: r.code, unit: r.unit, sex: r.gender, ageYears: ageAt(r.birth_date, r.t), sourceLow: r.ref_low, sourceHigh: r.ref_high,
    sourceUnit: r.ref_unit, sourceFlag: r.source_flag, useDemo: r.system === LOINC });
  const n = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  return { flag: judge(Number(r.value_num), range, r.unit), range: { low: n(range.low), high: n(range.high), unit: range.unit || null, source: range.source } };
}
// Rows from caseSql -> the answer's groups. Every group is present (empty ones too) so a screen can draw one table per group.
function groupCase(rows) {
  const groups = new Map(GROUPS.map((g) => [g, { group: g, total: 0, shown: 0, truncated: false, items: [] }]));
  for (const r of rows) {
    const g = groups.get(r.grp) || groups.get('other');
    g.total = r.grp_total; g.shown += 1; g.truncated = g.shown < g.total;
    const item = { resource: r.resource, system: r.system, code: r.code, display: r.display, t: r.t, t_end: r.t_end, t_kind: r.t_kind, t_precision: r.t_precision,
      value: r.value_num === null ? null : Number(r.value_num), unit: r.unit, value_code: r.value_code, status: r.status, copies: r.copies };
    if (r.grp === 'labs' && r.value_num !== null) Object.assign(item, labOf(r));
    g.items.push(item);
  }
  return [...groups.values()];
}

const wholeNum = (v, dflt, min, max) => {
  if (v === undefined) return dflt;
  if (typeof v !== 'string' || !/^\d{1,9}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
};
// Optional search text: absent = '', else 1 to TEXT_MAX characters after trimming. Null when invalid.
const textOf = (v) => {
  if (v === undefined) return '';
  if (typeof v !== 'string' || v.length > 1000) return null;
  const t = v.trim();
  return t.length <= TEXT_MAX ? t : null;
};

function register(app, { getReadonly = () => null, logger = console } = {}) {
  app.get('/api/explorer/patients', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const timed = attach(res, { logger, route: '/api/explorer/patients' });
    const db = getReadonly();
    if (!db) return res.status(503).json({ success: false, code: 'NO_DATABASE', error: 'The database is not available.' });
    try {
      const q = req.query, sort = q.sort === undefined ? 'case_id' : q.sort;
      const search = textOf(q.q), element = textOf(q.element), limit = wholeNum(q.limit, PAGE_DEFAULT, PAGE_MIN, PAGE_MAX), offset = wholeNum(q.offset, 0, 0, 1e9);
      if (search === null || element === null || limit === null || offset === null || typeof sort !== 'string' || !Object.prototype.hasOwnProperty.call(SORTS, sort)) {
        return res.status(400).json({ success: false, code: 'BAD_EXPLORER', error: `Search and element text up to ${TEXT_MAX} characters, a limit from ${PAGE_MIN} to ${PAGE_MAX}, and a sort of ${Object.keys(SORTS).join(', ')}.` });
      }
      const batch = q.batch;
      if (!validSuffix(batch)) return res.status(400).json({ success: false, code: 'BAD_BATCH', error: 'Choose a valid batch.' });
      const batches = (await timed('batches', () => db.query(BATCHES_SQL))).rows.map((r) => r.batch).filter(validSuffix);
      if (!batches.includes(batch)) return res.status(404).json({ success: false, code: 'NO_BATCH', error: 'This batch has no elements.' });
      const pat = search ? likeOf(search) : '', el = element ? likeOf(element) : '';
      const { rows } = await timed('patients', () => db.query(patientsSql(batch, sort), [pat, el, limit, offset]));
      let total = rows.length ? rows[0].total : 0;
      if (!rows.length && offset > 0) total = (await timed('total', () => db.query(totalSql(batch), [pat, el]))).rows[0].total;
      res.json({
        success: true, batch, search, element, sort, offset, limit, total, has_more: offset + rows.length < total, counts_are: 'rows',
        patients: rows.map((r) => ({ case_id: r.case_id, points: r.points, by_resource: r.by_resource }))
      });
    } catch (e) {
      // The message can quote record values, so only the database error code and the names of the table, column and routine are kept.
      logger.error('Explorer failed:', [e.code || e.name, e.routine, e.table, e.column].filter(Boolean).join(' '));
      res.status(500).json({ success: false, code: 'EXPLORER_FAILED', error: 'Could not read the cases.', db_code: String(e.code || e.name || '').slice(0, 20) });
    }
  });

  // One case's data points, grouped. The batch is checked first; the id travels as a value.
  app.get('/api/explorer/patient', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const timed = attach(res, { logger, route: '/api/explorer/patient' });
    const db = getReadonly();
    if (!db) return res.status(503).json({ success: false, code: 'NO_DATABASE', error: 'The database is not available.' });
    try {
      const id = req.query.id;
      if (typeof id !== 'string' || id.trim() === '' || id.length > 255) return res.status(400).json({ success: false, code: 'BAD_EXPLORER', error: 'Give one case id of 1 to 255 characters.' });
      const batch = req.query.batch;
      if (!validSuffix(batch)) return res.status(400).json({ success: false, code: 'BAD_BATCH', error: 'Choose a valid batch.' });
      const batches = (await timed('batches', () => db.query(BATCHES_SQL))).rows.map((r) => r.batch).filter(validSuffix);
      if (!batches.includes(batch)) return res.status(404).json({ success: false, code: 'NO_BATCH', error: 'This batch has no elements.' });
      const { rows } = await timed('patient', () => db.query(caseSql(batch), [id, GROUP_CAP]));
      if (!rows.length) return res.status(404).json({ success: false, code: 'NO_CASE', error: 'This batch has no data points for that case id.' });
      res.json({ success: true, batch, case_id: id, total: rows[0].total, per_group_limit: GROUP_CAP, counts_are: 'distinct data points', groups: groupCase(rows) });
    } catch (e) {
      logger.error('Explorer failed:', [e.code || e.name, e.routine, e.table, e.column].filter(Boolean).join(' '));
      res.status(500).json({ success: false, code: 'EXPLORER_FAILED', error: 'Could not read the case.', db_code: String(e.code || e.name || '').slice(0, 20) });
    }
  });
}

module.exports = { GROUP_CAP, GROUPS, caseSql, groupCase, labOf, PAGE_DEFAULT, PAGE_MIN, PAGE_MAX, TEXT_MAX, SORTS, likeOf, patientsSql, totalSql, register };
