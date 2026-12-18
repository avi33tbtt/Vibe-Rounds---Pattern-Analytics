// VibeRounds Pattern Analytics: association miner, part 1a (row C3a, plan 5.2). Pure: no database, no patient data.
// candidates(dictionary, scope, params, opts) turns the element dictionary of one batch (rows as /api/elements gives them: system, code, display, patients, ...) into
// ordered, capped pairs of elements to test. Later rows add the 2x2 count SQL (C3b), the small-cell rule (C3c) and the statistics (C4).
// scope: { mode: 'all' } pairs every element with every other; { mode: 'groups', groups: [[{ system, code }, ...], ...] } pairs only members of the same group.
// Pre-filter (parameter min_exposed, a demo value passed in, never hard-coded here): an element seen in fewer patients than min_exposed cannot start a pair.
// An element is a system and a code (as in pattern-def.js); the same code in several resource types is one element, with its largest patient count.
// Pairs are unordered (association is symmetric): a is the element with the smaller key. Order: most patients first, then key, so a capped run keeps the best-supported pairs.
// Row C3b: pairCountsQuery(batch, pair) and countsOf(row) give the patient-level 2x2 counts of ONE pair from cce_<batch>: patients, never events. The SQL is parameterised (the batch name is checked
// by validSuffix, codes travel as $1 to $4), SELECT only, and returns five whole numbers: no patient id, date or record leaves the database. Run it with the read-only pool (getReadonly).
// A patient counts once, in the batch's patient set: rows without a patient (blank or 'unknown', the no_patient flag of cce.js) are not patients. A and B are plain elements (system and code):
// a value rule or a window on the pair is refused until the row that supports it, so a count never silently ignores part of the definition. Small cells are handled by C3c, not here.
// Self-test: node miner-assoc.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');

const MAX_ELEMENTS = 400;          // at most 79,800 pairs are looked at; more elements are dropped, fewest patients first, and the answer says so
const DEFAULT_MAX = 5000, HARD_MAX = 20000;
const C = (x, y) => (x < y ? -1 : x > y ? 1 : 0);   // byte order, like COLLATE "C"
const key = (e) => `${e.system}|${e.code}`;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const whole = (x, lo) => Number.isInteger(x) && x >= lo;

function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

// One element per system and code, with the largest patient count seen; rows without a readable system, code or count are left out.
function elementsOf(dictionary) {
  if (!Array.isArray(dictionary)) bad('the dictionary must be a list of rows');
  const by = new Map();
  for (const r of dictionary) {
    if (!isObj(r) || !isStr(r.system) || !isStr(r.code) || !whole(r.patients, 0)) continue;
    const k = key(r), old = by.get(k);
    if (!old || r.patients > old.patients) by.set(k, { system: r.system, code: r.code, display: typeof r.display === 'string' ? r.display : '', patients: r.patients });
  }
  return by;
}

function scopeGroups(scope, by) {
  if (scope === undefined || scope === null) scope = { mode: 'all' };
  if (!isObj(scope) || !['all', 'groups'].includes(scope.mode)) bad('scope.mode must be "all" or "groups"');
  if (scope.mode === 'all') return [[...by.keys()]];
  if (!Array.isArray(scope.groups) || !scope.groups.length) bad('scope.groups must be a non-empty list of groups');
  return scope.groups.map((g, i) => {
    if (!Array.isArray(g) || g.length < 2) bad(`scope.groups[${i}] must list at least 2 elements`);
    return [...new Set(g.map((e, j) => { if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`scope.groups[${i}][${j}] needs a system and a code`); return key(e); }))].filter((k) => by.has(k));
  });
}

function candidates(dictionary, scope, params, opts) {
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {};
  if (!whole(p.min_exposed, 1)) bad('params.min_exposed must be a whole number, 1 or more');
  const max = o.max_candidates === undefined ? DEFAULT_MAX : o.max_candidates;
  if (!whole(max, 1) || max > HARD_MAX) bad(`max_candidates must be a whole number from 1 to ${HARD_MAX}`);
  const by = elementsOf(dictionary), groups = scopeGroups(scope, by);
  const inScope = new Set(groups.flat());
  const eligible = [...inScope].filter((k) => by.get(k).patients >= p.min_exposed);
  const skipped_low = inScope.size - eligible.length;
  const ranked = eligible.sort((x, y) => by.get(y).patients - by.get(x).patients || C(x, y));
  const keep = new Set(ranked.slice(0, MAX_ELEMENTS)), dropped = Math.max(0, ranked.length - MAX_ELEMENTS);
  const seen = new Set(), pairs = [];
  for (const g of groups) {
    const ks = g.filter((k) => keep.has(k)).sort(C);
    for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
      const id = `${ks[i]}\n${ks[j]}`;
      if (seen.has(id)) continue;                                  // two groups can share a pair: it is tested once
      seen.add(id);
      const a = by.get(ks[i]), b = by.get(ks[j]);
      pairs.push({ a: { system: a.system, code: a.code }, b: { system: b.system, code: b.code }, patients_a: a.patients, patients_b: b.patients });
    }
  }
  pairs.sort((x, y) => (y.patients_a + y.patients_b) - (x.patients_a + x.patients_b) || C(key(x.a), key(y.a)) || C(key(x.b), key(y.b)));
  return { candidates: pairs.slice(0, max), total_pairs: pairs.length, truncated: pairs.length > max, elements_considered: keep.size, elements_skipped_low: skipped_low, elements_dropped: dropped };
}

// One scan of the batch: per patient, did they have A, did they have B; then four counts. Only the two codes of this pair are looked at.
function pairCountsQuery(batch, pair) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  if (!isObj(pair)) bad('the pair must be an object with a and b');
  for (const side of ['a', 'b']) {
    const e = pair[side];
    if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`pair.${side} needs a system and a code`);
    if (e.value_rule !== undefined || e.min_episodes !== undefined) bad(`pair.${side}: value rules and episode counts are not supported for counts yet`);
  }
  if (pair.window !== undefined) bad('pair.window is not supported for counts yet');
  if (key(pair.a) === key(pair.b)) bad('a and b must be different elements');
  const text = `WITH pt AS (
  SELECT patient, bool_or(system = $1 AND code = $2) AS a, bool_or(system = $3 AND code = $4) AS b
  FROM cce_${batch}
  WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'
  GROUP BY patient)
SELECT count(*)::int AS n, (count(*) FILTER (WHERE a AND b))::int AS both, (count(*) FILTER (WHERE a AND NOT b))::int AS a_only,
  (count(*) FILTER (WHERE b AND NOT a))::int AS b_only, (count(*) FILTER (WHERE NOT a AND NOT b))::int AS neither FROM pt`;
  return { text, values: [pair.a.system, pair.a.code, pair.b.system, pair.b.code] };
}

// The one answer row as { n, both, a_only, b_only, neither }, checked: whole numbers, and the four cells add up to n.
function countsOf(row) {
  if (!isObj(row)) bad('the count query gave no row');
  const out = {};
  for (const k of ['n', 'both', 'a_only', 'b_only', 'neither']) { const v = Number(row[k]); if (!whole(v, 0)) bad(`count ${k} is not a whole number`); out[k] = v; }
  if (out.both + out.a_only + out.b_only + out.neither !== out.n) bad('the four cells do not add up to the number of patients');
  return out;
}

async function pairCounts(db, batch, pair) {
  const q = pairCountsQuery(batch, pair);
  const r = await db.query(q.text, q.values);
  return countsOf(r.rows[0]);
}

module.exports = { candidates, pairCountsQuery, countsOf, pairCounts, MAX_ELEMENTS, DEFAULT_MAX, HARD_MAX };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const row = (code, patients, system = 'S') => ({ resource: 'Condition', system, code, display: code, count: patients * 2, patients });
  const dict = [row('a', 50), row('b', 40), row('c', 30), row('d', 5), row('a', 60, 'S')];
  const r = candidates(dict, { mode: 'all' }, { min_exposed: 20 });
  assert.deepStrictEqual(r.candidates.map((c) => c.a.code + c.b.code), ['ab', 'ac', 'bc']);
  assert.deepStrictEqual([r.total_pairs, r.truncated, r.elements_skipped_low, r.candidates[0].patients_a], [3, false, 1, 60]);
  assert.strictEqual(candidates(dict, undefined, { min_exposed: 20 }).total_pairs, 3);
  assert.throws(() => candidates(dict, { mode: 'all' }, {}), /min_exposed/);
  const q = pairCountsQuery('demo', { a: { system: 'S', code: 'a' }, b: { system: 'S', code: 'b' } });
  assert.ok(q.text.includes('FROM cce_demo') && q.values.length === 4 && !/INSERT|UPDATE|DELETE/i.test(q.text));
  assert.deepStrictEqual(countsOf({ n: 10, both: 2, a_only: 3, b_only: 1, neither: 4 }), { n: 10, both: 2, a_only: 3, b_only: 1, neither: 4 });
  assert.throws(() => countsOf({ n: 10, both: 2, a_only: 3, b_only: 1, neither: 3 }), /add up/);
  console.log('miner-assoc self-test ok');
}
