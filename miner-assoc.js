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
// Row C3c: applyCellRule(counts, params, opts) is the small-cell rule (PD-10) on the counts of one pair. Cells a=both, b=A only, c=B only, d=neither; exposed = a + b (patients with A).
// status is 'insufficient_data' when exposed < min_exposed or any cell is under the minimum cell; then no effect size may be worked out (cells is null) and the reasons say which rule hit.
// The minimum cell is never lower than MIN_CELL (5, cascade-strength.js) whatever the parameter says. With opts.mask (the default) the table shows '<5' for small cells and the total
// is left out whenever a cell is hidden (it would give a single hidden cell away). Only the owner's own signed-in view may pass mask: false. Otherwise status is null (C4 assigns the statistical status).
// Row C4a: assocStats(ready) works out the crude measures for ONE pair that passed applyCellRule (ok: true): support, confidence, lift, odds ratio with 95% CI (Woolf, Haldane when a cell is 0),
// and a p value: Fisher exact when any cell is under 10 (plan 5.2), otherwise the normal approximation to the log odds ratio (two-sided, same standard error as the CI). p_method says which.
// These describe counts in this dataset: crude, not adjusted, an association and not a cause (PD-9). Pure; uses stats.js.
// Row C4b: adjustRun(items) is the multiple-testing step (PD-11). items: one per candidate pair, in run order: { pair, rule: applyCellRule result, stats: assocStats result or null }.
// A pair counts as TESTED when it has stats (it passed the small-cell rule); the others are counted as not tested and listed with their reasons, so they never make q look better or worse.
// tests = number of tested pairs = the m of Benjamini-Hochberg (stats.js bhFdr), stored with the run. Returns { tests, items (same order, each with q, null when not tested), untested }. Input is not changed.
// Row C4c: assignStatus(result, params) gives the statistical status (PD-9, PD-11) of ONE adjustRun item { pair, rule, stats, q }, from the run parameters only: q_max, lift_min, lift_max (no defaults here; demo values live in the run).
// insufficient_data: the pair did not pass the small-cell rule (no stats, q null). Otherwise two checks: q below q_max, and lift at or above lift_min or at or below lift_max.
// supported = both pass; weak = exactly one passes (reported with which); unsupported = neither. The words describe an association in this dataset, never a cause. Returns { status, q_ok, lift_ok, reasons }.
// Self-test: node miner-assoc.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { MIN_CELL, hide } = require('./cascade-strength');
const { table2x2, fisherExact, bhFdr, Z95 } = require('./stats');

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

function applyCellRule(counts, params, opts) {
  const c = countsOf(counts), p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {};
  if (!whole(p.min_exposed, 1)) bad('params.min_exposed must be a whole number, 1 or more');
  if (p.min_cell !== undefined && !whole(p.min_cell, 1)) bad('params.min_cell must be a whole number, 1 or more');
  const minCell = Math.max(MIN_CELL, p.min_cell === undefined ? MIN_CELL : p.min_cell), mask = o.mask !== false;
  const cells = { a: c.both, b: c.a_only, c: c.b_only, d: c.neither };
  const exposed = c.both + c.a_only, reasons = [];
  if (exposed < p.min_exposed) reasons.push('too_few_exposed');
  const small = Object.keys(cells).filter((k) => cells[k] < minCell);
  if (small.length) reasons.push('small_cell');
  const hidden = mask && Object.keys(cells).some((k) => cells[k] < MIN_CELL);   // only a cell under 5 is hidden in the display (PD-10); a higher minimum cell still blocks the statistics
  const table = Object.fromEntries(Object.keys(cells).map((k) => [k, mask && cells[k] < MIN_CELL ? hide(cells[k]) : cells[k]]));
  const ok = reasons.length === 0;
  return { ok, status: ok ? null : 'insufficient_data', reasons, min_exposed: p.min_exposed, min_cell: minCell, table, n: hidden ? null : c.n, exposed: hidden ? null : exposed, cells: ok ? cells : null };
}

// Two-sided tail of the standard normal, 2 * (1 - Phi(|z|)) = erfc(|z| / sqrt 2); Numerical Recipes erfc, relative error under 1.2e-7 everywhere (so a tiny p stays tiny).
function erfc(x) {
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}

function assocStats(ready) {
  if (!isObj(ready) || ready.ok !== true || !isObj(ready.cells)) bad('assocStats needs a pair that passed the small-cell rule (applyCellRule ok: true)');
  const { a, b, c, d } = ready.cells;
  const t = table2x2(a, b, c, d);
  let p, method;
  if ([a, b, c, d].some((x) => x < 10)) { p = fisherExact(a, b, c, d); method = 'fisher_exact'; }
  else {
    const se = (Math.log(t.or_ci95[1]) - Math.log(t.or_ci95[0])) / (2 * Z95);
    p = erfc(Math.abs(Math.log(t.odds_ratio)) / se / Math.SQRT2); method = 'normal_log_odds_ratio';
  }
  return { cells: { a, b, c, d }, n: t.n, support: t.support, confidence: t.confidence, lift: t.lift, odds_ratio: t.odds_ratio, or_ci95: t.or_ci95, haldane_corrected: t.haldane_corrected,
    p: Math.min(1, p), p_method: method, direction: t.lift >= 1 ? 'positive' : 'negative' };
}

function adjustRun(items) {
  if (!Array.isArray(items)) bad('items must be a list');
  const tested = [];
  items.forEach((it, i) => {
    if (!isObj(it) || !isObj(it.rule)) bad(`items[${i}] needs a pair, rule and stats`);
    const has = it.stats !== null && it.stats !== undefined;
    if (has && (it.rule.ok !== true || !isObj(it.stats) || typeof it.stats.p !== 'number' || !(it.stats.p >= 0 && it.stats.p <= 1))) bad(`items[${i}]: stats need a pair that passed the small-cell rule and a p value from 0 to 1`);
    if (!has && it.rule.ok === true) bad(`items[${i}]: a pair that passed the small-cell rule must have stats`);
    if (has) tested.push(i);
  });
  const q = bhFdr(tested.map((i) => items[i].stats.p));
  const qOf = new Map(tested.map((i, k) => [i, q[k]]));
  const out = items.map((it, i) => ({ ...it, q: qOf.has(i) ? qOf.get(i) : null }));
  const untested = items.map((it, i) => ({ index: i, pair: it.pair, reasons: it.rule.reasons })).filter((x, i) => !qOf.has(i));
  return { tests: tested.length, items: out, untested };
}

function assignStatus(result, params) {
  if (!isObj(result) || !isObj(result.rule)) bad('result needs a pair, rule, stats and q (an adjustRun item)');
  const p = isObj(params) ? params : {};
  if (typeof p.q_max !== 'number' || !(p.q_max > 0 && p.q_max <= 1)) bad('params.q_max must be a number above 0 and at most 1');
  if (typeof p.lift_min !== 'number' || !(p.lift_min >= 1 && Number.isFinite(p.lift_min))) bad('params.lift_min must be a number, 1 or more');
  if (typeof p.lift_max !== 'number' || !(p.lift_max > 0 && p.lift_max <= 1)) bad('params.lift_max must be a number above 0 and at most 1');
  const has = result.stats !== null && result.stats !== undefined;
  if (!has) {
    if (result.rule.ok === true) bad('a pair that passed the small-cell rule must have stats');
    return { status: 'insufficient_data', q_ok: null, lift_ok: null, reasons: Array.isArray(result.rule.reasons) ? [...result.rule.reasons] : [] };
  }
  if (result.rule.ok !== true || !isObj(result.stats)) bad('stats need a pair that passed the small-cell rule');
  const lift = result.stats.lift;
  if (typeof result.q !== 'number' || !(result.q >= 0 && result.q <= 1)) bad('result.q must be a number from 0 to 1 (run adjustRun first)');
  if (typeof lift !== 'number' || Number.isNaN(lift) || lift < 0) bad('stats.lift must be a number, 0 or more');
  const q_ok = result.q < p.q_max, lift_ok = lift >= p.lift_min || lift <= p.lift_max;
  const reasons = [];
  if (!q_ok) reasons.push('q_not_below_max');
  if (!lift_ok) reasons.push('lift_between_thresholds');
  return { status: q_ok && lift_ok ? 'supported' : q_ok || lift_ok ? 'weak' : 'unsupported', q_ok, lift_ok, reasons };
}

module.exports = { candidates, pairCountsQuery, countsOf, pairCounts, applyCellRule, assocStats, adjustRun, assignStatus, erfc, MAX_ELEMENTS, DEFAULT_MAX, HARD_MAX };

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
  const r0 = applyCellRule({ n: 100, both: 10, a_only: 20, b_only: 30, neither: 40 }, { min_exposed: 20, min_cell: 5 });
  assert.deepStrictEqual([r0.ok, r0.status, r0.cells], [true, null, { a: 10, b: 20, c: 30, d: 40 }]);
  const r1 = applyCellRule({ n: 100, both: 3, a_only: 27, b_only: 30, neither: 40 }, { min_exposed: 20 });
  assert.deepStrictEqual([r1.status, r1.table.a, r1.n, r1.cells], ['insufficient_data', '<5', null, null]);
  const st = assocStats(applyCellRule({ n: 80, both: 20, a_only: 10, b_only: 5, neither: 45 }, { min_exposed: 20 }));
  assert.deepStrictEqual([st.odds_ratio, st.p_method, st.direction], [18, 'fisher_exact', 'positive']);
  assert.throws(() => assocStats(applyCellRule({ n: 80, both: 2, a_only: 28, b_only: 5, neither: 45 }, { min_exposed: 20 })), /small-cell/);
  const mk = (p) => ({ pair: 'x', rule: { ok: true, reasons: [] }, stats: { p } });
  const ar = adjustRun([mk(0.01), { pair: 'y', rule: { ok: false, reasons: ['small_cell'] }, stats: null }, mk(0.04), mk(0.03)]);
  assert.deepStrictEqual([ar.tests, ar.items[1].q, ar.untested.length], [3, null, 1]);
  assert.ok(Math.abs(ar.items[0].q - 0.03) < 1e-12 && Math.abs(ar.items[2].q - 0.04) < 1e-12);
  const P4 = { q_max: 0.05, lift_min: 1.5, lift_max: 0.67 }, it = (q, lift) => ({ pair: 'x', rule: { ok: true, reasons: [] }, stats: { lift }, q });
  assert.deepStrictEqual([assignStatus(it(0.01, 2), P4).status, assignStatus(it(0.01, 1.2), P4).status, assignStatus(it(0.2, 2), P4).status, assignStatus(it(0.2, 1.2), P4).status], ['supported', 'weak', 'weak', 'unsupported']);
  assert.strictEqual(assignStatus({ pair: 'y', rule: { ok: false, reasons: ['small_cell'] }, stats: null, q: null }, P4).status, 'insufficient_data');
  console.log('miner-assoc self-test ok');
}
