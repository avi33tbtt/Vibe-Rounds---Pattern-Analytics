// VibeRounds Pattern Analytics: list of populations (row PP1, plan section 10).
// GET /api/populations: one entry per imported batch (`batch:<suffix>`) and per group of batches (`group:<base>`, 2 or more
// batches named <base> or <base>_<n>; a group of one batch is the same population as that batch, so it is not listed twice).
// Counts only: patients, resources per type, first and last import time, and whether the stored summaries are fresh.
// Every count under 5 is shown as "<5" (PD-10). Never a patient id, a value, a code or a source reference.
// Read-only pool only. Sign-in, permission (app:access) and audit (population.list) come from security.js.
// `summary.state`: none = no stored summary; fresh = all three kinds are stored and none is older than the last import;
// stale = stored but incomplete or older than the last import. The exact dataset-hash check stays in the elements routes (PF9):
// this list does not read every row, so it only compares times.
// Row PP6: GET /api/populations/:key/delete-plan (a dry run) and DELETE /api/populations/:key with { confirm: <key> } (permission data:delete,
// admin only, set in security.js). Both use the owner pool. A wrong or missing confirm text is a 400 before any SQL. The audit entry
// (population.delete) holds the key and counts only. `busy(batches)` tells whether a job runs on those batches; the default reads
// app.locals.busyBatches, which the cascade test job (PJ6) fills while it runs. Import jobs (PJ8) must add theirs the same way.
// Self-test: node populations-routes.js --selftest
'use strict';

const { FHIR_TABLES, validSuffix, isReservedSuffix } = require('./fhir-tables');
const { KINDS, get } = require('./batch-summary');
const { baseOf, toKey, parse, suffixes } = require('./population');
const { hide } = require('./cascade-strength');
const { attach } = require('./perf');
const { plan: deletePlan, remove } = require('./population-delete');

const LIMIT = 200;   // batches per answer; `truncated` says when there are more
const PREFIX = 'fhir_patient_';

// Every batch that has a patient table. The names come from the catalog and are checked again (validSuffix) before any SQL text is built.
const BATCHES_SQL = `SELECT substr(c.relname, ${PREFIX.length + 1}) AS batch FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r' AND left(c.relname, ${PREFIX.length}) = '${PREFIX}' ORDER BY c.relname COLLATE "C" LIMIT ${LIMIT + 1}`;

const checked = (batch) => { if (!validSuffix(batch)) throw new Error('Invalid batch id'); return batch; };

// One row per resource type (count and import times) plus the stored-summary facts. Only the batch is in SQL text, and only after validSuffix;
// the batch in the summary subquery is a parameter ($1).
function batchSql(batch) {
  checked(batch);
  const parts = FHIR_TABLES.map((t) => `SELECT '${t.res}'::text AS resource, count(*)::int AS n, min(imported_at) AS first_at, max(imported_at) AS last_at FROM ${t.tbl}_${batch}`);
  return `WITH t AS (${parts.join('\n UNION ALL ')}),
s AS (SELECT count(DISTINCT kind)::int AS kinds, min(computed_at) AS computed_at FROM batch_summary WHERE batch = $1)
SELECT t.resource, t.n, t.first_at::timestamptz AS first_at, t.last_at::timestamptz AS last_at, s.kinds, s.computed_at,
  (s.computed_at >= (SELECT max(last_at) FROM t)::timestamptz) AS after_import
FROM t CROSS JOIN s`;
}

// Distinct patients over the patient tables of every batch of a group (a patient id can repeat across batches).
function patientsSql(batches) {
  const rows = batches.map((b) => `SELECT regexp_replace(patient_id, '^urn:uuid:', '') AS pid FROM ${PREFIX}${checked(b)}`);
  if (!rows.length) throw new Error('No batch');
  return `SELECT count(DISTINCT pid)::int AS patients FROM (${rows.join(' UNION ALL ')}) x`;
}
const patientsOfBatchSql = (batch) => `SELECT count(DISTINCT regexp_replace(patient_id, '^urn:uuid:', ''))::int AS patients FROM ${PREFIX}${checked(batch)}`;

const iso = (d) => (d ? new Date(d).toISOString() : null);

// Rows of batchSql() -> the true (unmasked) facts of one batch.
function factsOf(rows) {
  const resources = Object.fromEntries(FHIR_TABLES.map((t) => [t.res, 0]));
  let first = null, last = null;
  for (const r of rows) {
    resources[r.resource] = (resources[r.resource] || 0) + r.n;
    if (r.first_at && (!first || new Date(r.first_at) < new Date(first))) first = r.first_at;
    if (r.last_at && (!last || new Date(r.last_at) > new Date(last))) last = r.last_at;
  }
  const r0 = rows[0] || {};
  const kinds = Number(r0.kinds) || 0;
  const summary = !kinds ? 'none' : (kinds >= KINDS.length && r0.after_import !== false ? 'fresh' : 'stale');
  return { resources, first, last, summary, computed_at: r0.computed_at || null };
}

// Members of a group -> one fact set: counts add up, times widen, the summary is only fresh when every member's is, none when no member has one.
function combine(list) {
  const resources = {};
  for (const f of list) for (const [k, v] of Object.entries(f.resources)) resources[k] = (resources[k] || 0) + v;
  const dates = (key, pick) => list.map((f) => f[key]).filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[pick === 'min' ? 0 : list.filter((f) => f[key]).length - 1] || null;
  const states = list.map((f) => f.summary);
  const summary = states.every((s) => s === 'none') ? 'none' : states.every((s) => s === 'fresh') ? 'fresh' : 'stale';
  const computed = list.map((f) => f.computed_at).filter(Boolean).sort((a, b) => new Date(a) - new Date(b));
  return { resources, first: dates('first', 'min'), last: dates('last', 'max'), summary, computed_at: states.includes('none') ? null : computed[0] || null };
}

// The answer for one population: every count masked.
function entry(key, facts, patients, members) {
  const p = key.slice(0, key.indexOf(':'));
  return {
    key, type: p, name: key.slice(p.length + 1), ...(p === 'group' ? { batches: members.length } : {}),
    patients: hide(patients),
    resources: Object.fromEntries(Object.entries(facts.resources).map(([k, v]) => [k, hide(v)])),
    imported: { first: iso(facts.first), last: iso(facts.last) },
    summary: { state: facts.summary, computed_at: facts.summary === 'none' ? null : iso(facts.computed_at) }
  };
}

// Pure: the batch suffixes shown (not the reserved EMR ones, which this app never imports into) and the groups of 2 or more.
function plan(suffixes) {
  const batches = [...new Set((suffixes || []).filter((s) => validSuffix(s) && !isReservedSuffix(s)))].sort();
  const bases = new Map();
  for (const b of batches) { const k = baseOf(b); bases.set(k, [...(bases.get(k) || []), b]); }
  const groups = [...bases].filter(([, m]) => m.length > 1).map(([base, members]) => ({ key: `group:${base}`, members }));
  return { batches, groups };
}

// Row PP2: the element view of the members, read as one set. Only checked suffixes go into SQL text.
const LIST_MAX = 500;   // code-system rows per answer; `truncated` says when there are more
function unionOf(members) {
  if (!members.length) throw new Error('No batch');
  return members.map((b) => `SELECT resource, system, patient, t_kind, t_precision FROM cce_${checked(b)}`).join(' UNION ALL ');
}
const systemsSql = (members) => `SELECT resource, COALESCE(system, '') AS system, count(*)::int AS n, count(DISTINCT patient)::int AS patients
FROM (${unionOf(members)}) x GROUP BY resource, COALESCE(system, '') ORDER BY resource COLLATE "C", COALESCE(system, '') COLLATE "C" LIMIT ${LIST_MAX + 1}`;
const timeKindsSql = (members) => `SELECT COALESCE(t_kind, 'none') AS kind, COALESCE(t_precision, 'none') AS precision, count(*)::int AS n
FROM (${unionOf(members)}) x GROUP BY COALESCE(t_kind, 'none'), COALESCE(t_precision, 'none')
ORDER BY COALESCE(t_kind, 'none') COLLATE "C", COALESCE(t_precision, 'none') COLLATE "C"`;
const VIEWS_SQL = require('./elements-routes').BATCHES_SQL;

// What is stored about the runs and patterns that used a population: nothing yet. Evidence rows carry no population and pa_run
// arrives with row C11, so a count here would be invented. The answer says so instead of showing 0.
const USED_BY = Object.freeze({ runs: null, patients: null, recorded: false, note: 'Not recorded yet: saved evidence does not store its population and runs arrive with row C11.' });

// The counts of a set of batches: true (unmasked) facts, patients and the combined entry.
async function loadCounts(db, key, members, timed) {
  const facts = new Map(), patients = new Map();
  await timed('counts', async () => {
    for (const b of members) {
      facts.set(b, factsOf((await db.query(batchSql(b), [b])).rows));
      patients.set(b, (await db.query(patientsOfBatchSql(b))).rows[0].patients);
    }
  });
  const all = members.map((b) => facts.get(b));
  const n = members.length === 1 ? patients.get(members[0]) : (await timed('patients', () => db.query(patientsSql(members)))).rows[0].patients;
  return { facts, patients, entry: entry(key, members.length === 1 ? all[0] : combine(all), n, members) };
}

const REFUSED_STATUS = { BAD_KEY: 400, NO_POPULATION: 404, RESERVED: 403, JOB_RUNNING: 409 };

function registerDelete(app, { getPool, busy, logger }) {
  const express = require('express');
  const no = (res, status, code, error) => res.status(status).json({ success: false, code, error });
  const refused = (res, r) => no(res, REFUSED_STATUS[r.refused.code] || 400, r.refused.code, r.refused.reason);
  const owner = (req, res) => {
    res.set('Cache-Control', 'no-store');
    const pool = getPool();
    if (!pool) { no(res, 503, 'NO_DATABASE', 'The database is not available.'); return null; }
    return pool;
  };
  const failed = (res, what, e) => {
    logger.error(`${what} failed:`, [e.code || e.name, e.routine, e.table].filter(Boolean).join(' '));   // never the message: it can quote values
    no(res, 500, 'POPULATION_DELETE_FAILED', `Could not ${what}.`);
  };

  app.get('/api/populations/:key/delete-plan', async (req, res) => {
    const key = req.params.key;
    if (!parse(key) || key.length > 255) return no(res, 400, 'BAD_KEY', 'Choose a valid population.');
    const pool = owner(req, res); if (!pool) return;
    try {
      const r = await deletePlan(pool, key);
      if (!r.ok) return refused(res, r);
      const { tombstone, ...shown } = r;
      res.json({ success: true, ...shown, will_keep: 'Patterns, runs and masked evidence stay. A tombstone (name, counts, who, when) is kept.' });
    } catch (e) { failed(res, 'make the delete plan', e); }
  });

  app.delete('/api/populations/:key', express.json({ limit: '1kb' }), async (req, res) => {
    const key = req.params.key;
    if (!parse(key) || key.length > 255) return no(res, 400, 'BAD_KEY', 'Choose a valid population.');
    const confirm = req.body && typeof req.body === 'object' ? req.body.confirm : undefined;
    if (confirm !== key) return no(res, 400, 'BAD_CONFIRM', 'Type the population name exactly to confirm.');   // before any SQL
    const who = req.user && typeof req.user.email === 'string' ? req.user.email : null;
    if (!who) return no(res, 403, 'NO_USER', 'Deleting needs a signed-in user.');
    const pool = owner(req, res); if (!pool) return;
    try {
      const r = await remove(pool, key, who, { busy });
      if (!r.ok) return refused(res, r);
      req.auditDetails = { population: key, batches: r.batches.length, tables: r.removed.tables, views: r.removed.views, summaries: r.removed.summaries, rows: r.removed.rows };
      res.json({ success: true, key, batches: r.batches, removed: r.removed, tombstone_id: r.tombstone_id, deleted_at: r.deleted_at });
    } catch (e) { failed(res, 'delete the population', e); }
  });
}

// busy(batches): true while a cascade test job reads one of them (cascade-routes.js keeps the counts in app.locals.busyBatches, row PJ6).
function register(app, { getReadonly = () => null, getPool = () => null, busy = (batches) => { const m = app.locals.busyBatches; return !!m && batches.some((b) => m.get(b) > 0); }, logger = console } = {}) {
  registerDelete(app, { getPool, busy, logger });
  const guard = (path, what, handler) => app.get(path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const timed = attach(res, { logger, route: path });
    const db = getReadonly();
    if (!db) return res.status(503).json({ success: false, code: 'NO_DATABASE', error: 'The database is not available.' });
    try {
      await handler(req, res, db, timed);
    } catch (e) {
      // The message can quote record values, so only the database error code and the names of the table, column and routine are kept.
      logger.error(`${what} failed:`, [e.code || e.name, e.routine, e.table, e.column].filter(Boolean).join(' '));
      res.status(500).json({ success: false, code: 'POPULATIONS_FAILED', error: `Could not read the ${what.toLowerCase()}.`, db_code: String(e.code || e.name || '').slice(0, 20) });
    }
  });
  const shown = async (db, timed) => plan((await timed('batches', () => db.query(BATCHES_SQL))).rows.map((r) => r.batch));

  guard('/api/populations', 'Populations', async (req, res, db, timed) => {
    const found = (await timed('batches', () => db.query(BATCHES_SQL))).rows.map((r) => r.batch);
    const { batches, groups } = plan(found.slice(0, LIMIT));
    const facts = new Map(), patients = new Map(), out = [];
    await timed('counts', async () => {
      for (const b of batches) {
        facts.set(b, factsOf((await db.query(batchSql(b), [b])).rows));
        patients.set(b, (await db.query(patientsOfBatchSql(b))).rows[0].patients);
      }
    });
    for (const b of batches) out.push(entry(toKey(`batch:${b}`), facts.get(b), patients.get(b), [b]));
    await timed('groups', async () => {
      for (const g of groups) out.push(entry(g.key, combine(g.members.map((m) => facts.get(m))), (await db.query(patientsSql(g.members))).rows[0].patients, g.members));
    });
    res.json({ success: true, populations: out, truncated: found.length > LIMIT });
  });

  // Details of one population. The key must be canonical (population.parse) and name a listed population before it reaches any SQL.
  guard('/api/populations/:key', 'Population details', async (req, res, db, timed) => {
    const key = req.params.key, p = parse(key);
    if (!p || key.length > 255) return res.status(400).json({ success: false, code: 'BAD_KEY', error: 'Choose a valid population.' });
    const { batches, groups } = await shown(db, timed);
    const members = p.type === 'batch' ? suffixes(key, batches) : (groups.find((g) => g.key === key) || { members: [] }).members;
    if (!members.length) return res.status(404).json({ success: false, code: 'NO_POPULATION', error: 'This population does not exist.' });
    const views = new Set((await timed('views', () => db.query(VIEWS_SQL))).rows.map((r) => r.batch));
    const withView = members.filter((m) => views.has(m));
    const { entry: head } = await loadCounts(db, key, members, timed);
    const sys = withView.length ? (await timed('code_systems', () => db.query(systemsSql(withView)))).rows : [];
    const kinds = withView.length ? (await timed('time_kinds', () => db.query(timeKindsSql(withView)))).rows : [];
    const datasets = [];
    for (const b of members) {
      let row = null;
      try { row = await get(db, b, 'dictionary'); } catch (e) { logger.warn('Stored summary not read:', e.code || e.name); }
      datasets.push({ batch: b, hash: row ? row.dataset_hash : null, computed_at: row ? iso(row.computed_at) : null });
    }
    res.json({
      success: true, ...head, members,
      elements: { views: withView.length, batches: members.length },
      code_systems: sys.slice(0, LIST_MAX).map((r) => ({ resource: r.resource, system: r.system, count: hide(r.n), patients: hide(r.patients) })),
      code_systems_truncated: sys.length > LIST_MAX,
      time_kinds: kinds.map((r) => ({ kind: r.kind, precision: r.precision, count: hide(r.n) })),
      datasets, hash_note: 'The hash is the one stored with each batch summary; it is not recalculated here.',
      used_by: USED_BY
    });
  });
}

module.exports = { LIMIT, BATCHES_SQL, batchSql, patientsSql, systemsSql, timeKindsSql, factsOf, combine, entry, plan, register };

module.exports.selftest = () => {
  const assert = require('assert');
  const p = plan(['demo', 'demo_1', 'demo_2', 'solo', 'emr', 'emr_2', 'Bad Name', 'demo']);
  assert.deepStrictEqual(p.batches, ['demo', 'demo_1', 'demo_2', 'solo']);                 // reserved, invalid and repeated names are out
  assert.deepStrictEqual(p.groups, [{ key: 'group:demo', members: ['demo', 'demo_1', 'demo_2'] }]);   // a single-batch group is not listed
  for (const bad of ['', 'x;drop', 'A', 'x'.repeat(31)]) assert.throws(() => batchSql(bad), /Invalid batch/);
  assert.ok(batchSql('demo').includes('FROM fhir_patient_demo') && batchSql('demo').includes('batch = $1'));
  assert.throws(() => patientsSql(['demo', 'x;drop']), /Invalid batch/);
  const rows = (kinds, after, n = 3) => FHIR_TABLES.map((t, i) => ({ resource: t.res, n: i === 0 ? n : 0, first_at: '2026-12-01T00:00:00Z', last_at: '2026-12-02T00:00:00Z', kinds, computed_at: '2026-12-03T00:00:00Z', after_import: after }));
  assert.strictEqual(factsOf(rows(0, null)).summary, 'none');
  assert.strictEqual(factsOf(rows(KINDS.length, true)).summary, 'fresh');
  assert.strictEqual(factsOf(rows(KINDS.length, false)).summary, 'stale');                 // older than the last import
  assert.strictEqual(factsOf(rows(1, true)).summary, 'stale');                             // not every kind stored
  const a = factsOf(rows(KINDS.length, true, 4)), b = factsOf(rows(0, null, 4));
  assert.strictEqual(combine([a, a]).summary, 'fresh'); assert.strictEqual(combine([a, b]).summary, 'stale'); assert.strictEqual(combine([b, b]).summary, 'none');
  assert.strictEqual(combine([a, b]).resources.Patient, 8);
  const e = entry('batch:demo', a, 4, ['demo']);
  assert.strictEqual(e.patients, '<5'); assert.strictEqual(e.resources.Patient, '<5'); assert.strictEqual(entry('batch:demo', a, 12, ['demo']).patients, 12);
  console.log('populations-routes.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
