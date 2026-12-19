// VibeRounds Pattern Analytics: drill-down to source record references (row C14c, plan section 6 sample_refs, PD-10).
// sampleRefs(db, batch, pair, opts) gives a capped list of { resource, source_ref } (a resource type and the record's own reference) for patients who have BOTH elements of the pair.
// kinds: association, sequence, unexpected, rare (opts.kind). temporal, rate and outlier have no drill-down (counts only): they are refused. Owner to confirm.
// db is the READ-ONLY pool (getReadonly). ONE parameterised SELECT over cce_<batch>; the batch id is checked by validSuffix, codes travel as values.
// The small-cell rule (PD-10) is checked INSIDE that statement: the four patient cells (both, A only, B only, neither) must each be at least MIN_CELL (5), otherwise the statement returns no reference at all and the call is refused with code 'small_cell'.
// A reference is the record's own id (the rows of A and B of those patients); no patient id, no date and no value leaves the database. The list is ordered by resource type, then reference (byte order), so the same call gives the same list.
// Cap: default 20, at most 50 (opts.limit). A value that is not a whole number from 1 to 50 is refused, never clamped.
// Self-test: node drill.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { MIN_CELL } = require('./cascade-strength');

const DEFAULT_LIMIT = 20, MAX_LIMIT = 50;
const KINDS = Object.freeze(['association', 'sequence', 'unexpected', 'rare']);
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '' && x.length <= 200;
const bad = (msg, code = 'invalid') => { const e = new Error(msg); e.code = code; throw e; };

// refsQuery(batch, pair, limit): { text, values }. One row per reference, or ONE row with null resource and source_ref when the pair has none; ok is false when a cell is under MIN_CELL (then no reference is returned).
function refsQuery(batch, pair, limit) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  if (!isObj(pair)) bad('the pair must be an object with a and b');
  for (const side of ['a', 'b']) {
    const e = pair[side];
    if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`pair.${side} needs a system and a code`);
    if (e.value_rule !== undefined || e.min_episodes !== undefined) bad(`pair.${side}: value rules and episode counts are not supported yet`);
  }
  if (pair.window !== undefined) bad('pair.window is not supported');
  if (pair.a.system === pair.b.system && pair.a.code === pair.b.code) bad('a and b must be different elements');
  const text = `WITH pt AS (
  SELECT patient, bool_or(system = $1 AND code = $2) AS a, bool_or(system = $3 AND code = $4) AS b
  FROM cce_${batch}
  WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'
  GROUP BY patient),
cl AS (SELECT (count(*) FILTER (WHERE a AND b) >= $5::int AND count(*) FILTER (WHERE a AND NOT b) >= $5::int
  AND count(*) FILTER (WHERE b AND NOT a) >= $5::int AND count(*) FILTER (WHERE NOT a AND NOT b) >= $5::int) AS ok FROM pt),
refs AS (
  SELECT DISTINCT e.resource, e.source_ref FROM cce_${batch} e JOIN pt ON pt.patient = e.patient
  WHERE pt.a AND pt.b AND ((e.system = $1 AND e.code = $2) OR (e.system = $3 AND e.code = $4))
    AND NULLIF(btrim(e.source_ref), '') IS NOT NULL
  ORDER BY e.resource COLLATE "C", e.source_ref COLLATE "C" LIMIT $6::int)
SELECT cl.ok, r.resource, r.source_ref FROM cl LEFT JOIN refs r ON cl.ok ORDER BY r.resource COLLATE "C", r.source_ref COLLATE "C"`;
  return { text, values: [pair.a.system, pair.a.code, pair.b.system, pair.b.code, MIN_CELL, limit] };
}

// sampleRefs(db, batch, pair, opts): { kind, cap, refs: [{ resource, source_ref }] }. Errors: code 'invalid' (bad input), 'no_drilldown' (kind without drill-down), 'small_cell' (PD-10).
async function sampleRefs(db, batch, pair, opts) {
  const o = isObj(opts) ? opts : {};
  if (!db || typeof db.query !== 'function') bad('sampleRefs needs the read-only database pool');
  if (!KINDS.includes(o.kind)) bad(o.kind === 'temporal' || o.kind === 'rate' || o.kind === 'outlier' ? `${o.kind} has no drill-down (counts only)` : 'kind must be association, sequence, unexpected or rare', o.kind === 'temporal' || o.kind === 'rate' || o.kind === 'outlier' ? 'no_drilldown' : 'invalid');
  const limit = o.limit === undefined ? DEFAULT_LIMIT : o.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) bad(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
  const q = refsQuery(batch, pair, limit);
  const r = await db.query(q.text, q.values);
  const rows = Array.isArray(r && r.rows) ? r.rows : [];
  if (rows.length === 0 || rows.some((x) => x.ok !== true)) bad(`Source records are not shown when a patient count is under ${MIN_CELL}.`, 'small_cell');
  const refs = rows.filter((x) => isStr(x.resource) && isStr(x.source_ref)).slice(0, limit).map((x) => ({ resource: x.resource, source_ref: x.source_ref }));
  return { kind: o.kind, cap: limit, refs };
}

module.exports = { sampleRefs, refsQuery, KINDS, DEFAULT_LIMIT, MAX_LIMIT };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const pair = { a: { system: 'S', code: 'a' }, b: { system: 'S', code: 'b' } };
  const q = refsQuery('demo', pair, 20);
  assert.ok(/^\s*WITH/.test(q.text) && !/INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT/i.test(q.text));
  assert.deepStrictEqual(q.values, ['S', 'a', 'S', 'b', 5, 20]);
  assert.throws(() => refsQuery('bad;name', pair, 20), /batch/);
  assert.throws(() => refsQuery('demo', { a: pair.a, b: pair.a }, 20), /different/);
  const fake = (rows) => ({ query: async () => ({ rows }) });
  (async () => {
    assert.deepStrictEqual((await sampleRefs(fake([{ ok: true, resource: 'Condition', source_ref: 'c1' }]), 'demo', pair, { kind: 'association' })).refs, [{ resource: 'Condition', source_ref: 'c1' }]);
    await assert.rejects(sampleRefs(fake([{ ok: false, resource: null, source_ref: null }]), 'demo', pair, { kind: 'rare' }), { code: 'small_cell' });
    await assert.rejects(sampleRefs(fake([]), 'demo', pair, { kind: 'outlier' }), { code: 'no_drilldown' });
    await assert.rejects(sampleRefs(fake([]), 'demo', pair, { kind: 'rare', limit: 51 }), /limit/);
    console.log('drill.js selftest ok');
  })().catch((e) => { console.error(e); process.exit(1); });
}
