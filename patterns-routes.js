// VibeRounds Pattern Analytics: registry routes (row D4, plan section 10, PD-4, PD-7).
// POST /api/patterns: body { kind?, pattern_id?, title, definition, evidence: { stats, stat_status, run_id?, missingness?, time_summary? } }. Saves a candidate as a Draft (a new PAT, or a new version / new evidence run of pattern_id).
//   The saver is the signed-in user, never a body field. Unknown fields are refused. sample_refs is refused: a client never sends record references (the aggregate evidence is masked counts only, PD-10).
// The answer also lists the lifecycle labels (labels), so the page builds its label filter from the server and writes no status word itself.
// GET /api/patterns?kind=&created_by=&title=&lifecycle=&limit=&offset=: the registry list. GET /api/patterns/:id: one pattern with versions, evidence runs and the derived label.
// GET /api/patterns/export.json and /api/patterns/export.csv (row D9): the whole registry list, one line per pattern, no patient data. Same filters as the list (kind, created_by, title, lifecycle); no limit or offset (all rows).
//   Fields: id, kind, title, current version, definition hash, created at and by, evidence runs, label, statistical status, AI status, human status. No definition, no statistics, no evidence. Audit rule pattern.export: format and count only.
// Permissions come from security.js: POST patterns:run, GET app:access. Audit rules pattern.save, pattern.list and pattern.view (security.js): ids, version and counts only, never the title, definition or statistics.
// Owner pool (pa_ tables). Nothing here reads patient data. The label is derived from the human and AI review tables on every read (PD-6).
'use strict';
const express = require('express');
const registry = require('./registry');
const { humanReviews } = require('./human-review');
const { aiReviews } = require('./ai-review');

const BODY_KEYS = ['kind', 'pattern_id', 'title', 'definition', 'evidence'];
const EVIDENCE_KEYS = ['stats', 'stat_status', 'run_id', 'missingness', 'time_summary'];
const LIST_KEYS = ['kind', 'created_by', 'title', 'lifecycle', 'limit', 'offset'];
const EXPORT_COLUMNS = ['id', 'kind', 'title', 'current_version', 'definition_hash', 'created_at', 'created_by', 'evidence_count', 'label', 'statistical_status', 'ai_status', 'human_status'];
const EXPORT_PAGE = 200, EXPORT_MAX_PAGES = 25;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Row G3: the comparison rows of pa_revalidation per pattern, oldest first, as { [pattern_id]: { revalidations: [{ version, from_evidence, to_evidence, classification, created_at }] } }. Ids and words only: the delta is not read.
async function revalidationsOf(pool, ids) {
  const out = {};
  if (!Array.isArray(ids) || !ids.length) return out;
  const r = await pool.query('SELECT pattern_id, version, from_evidence::text AS from_evidence, to_evidence::text AS to_evidence, classification, created_at FROM pa_revalidation WHERE pattern_id = ANY($1::text[]) ORDER BY id', [ids]);
  for (const { pattern_id, ...row } of r.rows) (out[pattern_id] = out[pattern_id] || { revalidations: [] }).revalidations.push(row);
  return out;
}

// The reviews loader for the derived label: human decisions, AI reviews and revalidation comparisons, merged per pattern.
const reviewsFor = (pool) => async (ids) => {
  const [h, a, v] = await Promise.all([humanReviews(pool, ids), aiReviews(pool, ids), revalidationsOf(pool, ids)]);
  const out = {};
  for (const id of ids) if (h[id] || a[id] || v[id]) out[id] = { ...(h[id] || {}), ...(a[id] || {}), ...(v[id] || {}) };
  return out;
};

// Pure: the clean candidate from a request body, or an Error with code 'invalid'.
function readCandidate(body) {
  const bad = (m) => { const e = new Error(m); e.code = 'invalid'; throw e; };
  if (!isObj(body)) bad('The body must be an object.');
  for (const k of Object.keys(body)) if (!BODY_KEYS.includes(k)) bad(`${k} is not a field of a pattern candidate.`);
  if (!isObj(body.evidence)) bad('evidence must be an object.');
  for (const k of Object.keys(body.evidence)) if (!EVIDENCE_KEYS.includes(k)) bad(`evidence.${k} is not accepted here.`);
  return body;
}

// Pure: one export row from one list row; only the named columns, in order. Missing statuses become the word "none".
function exportRow(p) {
  const iso = (x) => (x instanceof Date ? x.toISOString() : x === null || x === undefined ? '' : String(x));
  return { id: p.id, kind: p.kind, title: p.title === undefined || p.title === null ? '' : String(p.title), current_version: p.current_version, definition_hash: p.definition_hash || '', created_at: iso(p.created_at), created_by: p.created_by || '',
    evidence_count: Number.isInteger(p.evidence_count) ? p.evidence_count : 0, label: p.lifecycle && p.lifecycle.label ? p.lifecycle.label : 'no evidence run',
    statistical_status: typeof p.stat_status === 'string' && p.stat_status ? p.stat_status : 'none', ai_status: (p.ai_status && p.ai_status.state) || 'none', human_status: (p.human_status && p.human_status.state) || 'none' };
}
// Pure: the CSV text of export rows (header line, then one line per row; cells that could run as a formula are defused by csvCell).
function exportCsv(rows, csvCell) {
  return [EXPORT_COLUMNS.join(',')].concat(rows.map((x) => EXPORT_COLUMNS.map((c) => csvCell(x[c])).join(','))).join('\r\n') + '\r\n';
}

// Pure: the checked list filters from a query string.
function readFilters(query) {
  const bad = (m) => { const e = new Error(m); e.code = 'invalid'; throw e; };
  const f = {};
  for (const [k, v] of Object.entries(query || {})) {
    if (!LIST_KEYS.includes(k)) bad(`${k} is not a filter.`);
    if (typeof v !== 'string' || v.trim() === '') bad(`${k} must be text.`);
    if (k === 'limit' || k === 'offset') { if (!/^[0-9]{1,6}$/.test(v)) bad(`${k} must be a whole number.`); f[k] = Number(v); } else f[k] = v;
  }
  return f;
}

const EXPORT_FILTERS = ['kind', 'created_by', 'title', 'lifecycle'];
function register(app, { getPool = () => null, logger = console, save = registry.saveDraft, list = registry.listPatterns, get = registry.getPattern, reviews = reviewsFor } = {}) {
  const parse = express.json({ limit: '256kb' });
  const body = (req, res, next) => parse(req, res, (err) => {
    if (!err) return next();
    const large = err.type === 'entity.too.large';
    res.status(large ? 413 : 400).json({ success: false, code: large ? 'TOO_LARGE' : 'BAD_JSON', error: large ? 'The request is too large.' : 'The request is not valid JSON.' });
  });
  const no = (res, status, code, error) => res.status(status).json({ success: false, code, error });
  const fail = (res, e, what) => {
    if (e && e.code === 'invalid') return no(res, 400, 'INVALID', e.message);
    logger.error(`Pattern ${what} failed:`, [e && e.code, e && e.name, e && e.routine, e && e.table, e && e.column].filter(Boolean).join(' '));   // the message can quote values: codes and names only
    no(res, 500, 'PATTERN_FAILED', `Could not ${what} the pattern.`);
  };

  app.post('/api/patterns', body, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const user = req.user && typeof req.user.email === 'string' && req.user.email.trim() ? req.user.email : null;
    if (!user) return no(res, 403, 'NO_USER', 'Saving needs a signed-in user.');
    const pool = getPool();
    if (!pool) return no(res, 503, 'NO_DATABASE', 'The database is not available.');
    try {
      const c = readCandidate(req.body);
      try { registry.checkCandidate(c, user); } catch (e) { e.code = 'invalid'; throw e; }
      let r;
      try { r = await save(pool, c, user); } catch (e) {
        if (/does not exist$/.test(e.message || '') && e.code === undefined) return no(res, 404, 'NO_PATTERN', 'That pattern does not exist.');
        if (e && e.code === '23503') return no(res, 400, 'INVALID', 'The evidence run does not exist.');
        throw e;
      }
      req.auditDetails = { pattern_id: r.id, version: r.version, new_version: r.new_version, evidence_id: r.evidence_id };
      res.status(201).json({ success: true, pattern: r });
    } catch (e) { fail(res, e, 'save'); }
  });

  // Row D9: the export. Registered before :id so "export.json" is never read as a pattern id.
  const exporter = (format) => async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const pool = getPool();
    if (!pool) return no(res, 503, 'NO_DATABASE', 'The database is not available.');
    try {
      const f = readFilters(req.query);
      for (const k of Object.keys(f)) if (!EXPORT_FILTERS.includes(k)) { const e = new Error(`${k} is not a filter of the export.`); e.code = 'invalid'; throw e; }
      const rows = [];
      for (let page = 0, total = 0; page < EXPORT_MAX_PAGES; page++) {
        const out = await list(pool, { ...f, limit: EXPORT_PAGE, offset: page * EXPORT_PAGE }, { reviews: reviews(pool) });
        total = out.total; rows.push(...out.patterns.map(exportRow));
        if (rows.length >= total || out.patterns.length === 0) break;
      }
      req.auditDetails = { format, count: rows.length };
      const name = `pattern-registry-${new Date().toISOString().slice(0, 10)}.${format}`;
      res.set('Content-Disposition', `attachment; filename="${name}"`);
      if (format === 'csv') return res.type('text/csv; charset=utf-8').send(exportCsv(rows, require('./security').audit.pure.csvCell));
      res.json({ success: true, note: 'Prototype. Synthetic or de-identified data only. Not for clinical use. Associations, not causal claims. No patient data is in this file.', exported_at: new Date().toISOString(), count: rows.length, patients_included: false, patterns: rows });
    } catch (e) { fail(res, e, 'export'); }
  };
  app.get('/api/patterns/export.json', exporter('json'));
  app.get('/api/patterns/export.csv', exporter('csv'));

  app.get('/api/patterns', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const pool = getPool();
    if (!pool) return no(res, 503, 'NO_DATABASE', 'The database is not available.');
    try {
      const out = await list(pool, readFilters(req.query), { reviews: reviews(pool) });
      req.auditDetails = { count: out.patterns.length, total: out.total };
      res.json({ success: true, labels: registry.LABELS, ...out });
    } catch (e) { fail(res, e, 'list'); }
  });

  app.get('/api/patterns/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!/^PAT-\d{6,}$/.test(req.params.id)) return no(res, 404, 'NO_PATTERN', 'That pattern does not exist.');
    const pool = getPool();
    if (!pool) return no(res, 503, 'NO_DATABASE', 'The database is not available.');
    try {
      const p = await get(pool, req.params.id, { reviews: reviews(pool) });
      if (!p) return no(res, 404, 'NO_PATTERN', 'That pattern does not exist.');
      req.auditDetails = { pattern_id: p.id, version: p.current_version, evidence_runs: p.evidence.length };
      res.json({ success: true, pattern: p });
    } catch (e) { fail(res, e, 'read'); }
  });
}

module.exports = { register, readCandidate, readFilters, reviewsFor, revalidationsOf, exportRow, exportCsv, EXPORT_COLUMNS };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.deepStrictEqual(readFilters({ limit: '5', kind: 'cascade' }), { limit: 5, kind: 'cascade' });
  for (const q of [{ x: 'y' }, { limit: '0.5' }, { kind: ['a', 'b'] }, { title: ' ' }]) assert.throws(() => readFilters(q), (e) => e.code === 'invalid');
  assert.throws(() => readCandidate({ title: 't', evidence: { sample_refs: [] } }), /sample_refs|not accepted/);
  assert.throws(() => readCandidate({ created_by: 'x', evidence: {} }), (e) => e.code === 'invalid');
  assert.ok(readCandidate({ title: 't', evidence: { stats: {} } }));
  console.log('patterns-routes self-test ok');
}
