// VibeRounds Pattern Analytics: registry routes (row D4, plan section 10, PD-4, PD-7).
// POST /api/patterns: body { kind?, pattern_id?, title, definition, evidence: { stats, stat_status, run_id?, missingness?, time_summary? } }. Saves a candidate as a Draft (a new PAT, or a new version / new evidence run of pattern_id).
//   The saver is the signed-in user, never a body field. Unknown fields are refused. sample_refs is refused: a client never sends record references (the aggregate evidence is masked counts only, PD-10).
// The answer also lists the lifecycle labels (labels), so the page builds its label filter from the server and writes no status word itself.
// GET /api/patterns?kind=&created_by=&title=&lifecycle=&limit=&offset=: the registry list. GET /api/patterns/:id: one pattern with versions, evidence runs and the derived label.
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
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// The reviews loader for the derived label: human decisions and AI reviews, merged per pattern.
const reviewsFor = (pool) => async (ids) => {
  const [h, a] = await Promise.all([humanReviews(pool, ids), aiReviews(pool, ids)]);
  const out = {};
  for (const id of ids) if (h[id] || a[id]) out[id] = { ...(h[id] || {}), ...(a[id] || {}) };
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

module.exports = { register, readCandidate, readFilters, reviewsFor };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.deepStrictEqual(readFilters({ limit: '5', kind: 'cascade' }), { limit: 5, kind: 'cascade' });
  for (const q of [{ x: 'y' }, { limit: '0.5' }, { kind: ['a', 'b'] }, { title: ' ' }]) assert.throws(() => readFilters(q), (e) => e.code === 'invalid');
  assert.throws(() => readCandidate({ title: 't', evidence: { sample_refs: [] } }), /sample_refs|not accepted/);
  assert.throws(() => readCandidate({ created_by: 'x', evidence: {} }), (e) => e.code === 'invalid');
  assert.ok(readCandidate({ title: 't', evidence: { stats: {} } }));
  console.log('patterns-routes self-test ok');
}
