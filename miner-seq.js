// VibeRounds Pattern Analytics: sequence miner, part 1a (row C5a, plan 5.2, PD-12). Pure: no database, no patient data.
// classifyOrder(firstA, firstB, params) sorts ONE patient into one class from the first A and the first B. Each is { t, kind, precision } as cce-time.js gives it (t_kind as kind), or null.
// params.window_days: a whole number, 1 or more, passed in (a demo value, never hard-coded here). Question: did B come after A within the window (A then B), or A after B within it (B then A)?
// Order of checks (first hit wins): a missing element or time -> no_time; different time kinds -> kind_mismatch (kinds are never merged or swapped, PD-12);
// precision year or month -> too_coarse (a day cannot be told); then the comparison is at DAY precision on the calendar date (an instant counts by its UTC date):
// same calendar day -> same_day (never "before" or "after"); B later than A by 1..window_days days -> a_then_b; A later than B by 1..window_days -> b_then_a; farther apart -> neither.
// tallyOrder(classes) counts a list of classes (strings from classifyOrder) and returns every class, n, and usable (the four classes that have a comparison). The counts describe order in this dataset: an association in time, not a cause (PD-9).
// Row C5b: seqCountsQuery(batch, pair, params) gives the counts of ONE ordered pair (A then B) from cce_<batch>: patients, never events. Per patient the FIRST A and FIRST B are the earliest dated rows of each element (ties: text order),
// carrying t, t_kind and t_precision; only patients that have BOTH elements are classified, by exactly the C5a rules (no_time = an element is present but none of its rows has a time). The one answer row is
// { n (patients in the batch), both_present, a_then_b, b_then_a, same_day, neither, no_time, kind_mismatch, too_coarse } and the seven classes add up to both_present. The SQL is parameterised (the batch name is checked by validSuffix,
// codes and the window travel as $1 to $5), SELECT only; no patient id, date or record leaves the database. Run it with the read-only pool (getReadonly). Rows without a patient (blank or 'unknown') are not patients.
// A and B are plain elements (system and code): value rules, episode counts and a pair window are refused here, so a count never silently ignores part of the definition. Unlike candidates(), the pair is ordered: A is the one that should come first.
// Row C5c: applyOrderCellRule(counts, params, opts) is the small-cell rule (PD-10) on the counts of ONE pair (seqCountsOf shape). Two separate things:
// STATUS: insufficient_data (cells null, so no statistics) when the KEY cell is small: ordered = a_then_b + b_then_a (the pairs the direction test works on) is under the minimum cell (reason small_key_cell),
// or usable = a_then_b + b_then_a + same_day + neither is under params.min_exposed (reason too_few_usable). A direction that is 0 beside a large other direction is NOT a small key cell: the statistics may run.
// DISPLAY: with opts.mask (the default) every class count under 5 shows as '<5' (a 0 too), and the totals both_present, usable and ordered are left out (null) whenever a class is hidden, because they would give it away;
// so is the unusable share. n (patients in the batch) is not a sum of the classes and stays. Only the owner's own signed-in view may pass mask: false. A later row that works out a ratio or p from the cells must not show it in a masked view while a class is hidden.
// The minimum cell is never lower than MIN_CELL (5, cascade-strength.js) whatever the parameter says. Unusable = no_time + kind_mismatch + too_coarse: patients with both elements that could not be put in order; their share of both_present is reported.
// Row C6: seqStats(ready) works out the crude direction measures for ONE pair that passed applyOrderCellRule (ok: true): ordered = a_then_b + b_then_a, direction_share = a_then_b / ordered, ratio = a_then_b / b_then_a (null when b_then_a is 0),
// and the exact two-sided sign test (stats.js signTest) of a_then_b against b_then_a at 0.5. same_day (day-precision ties) and neither are reported but are NOT in the test: a tie is not "before". direction: a_first, b_first or balanced (share exactly 0.5).
// seqStatus(result, params) gives the statistical status (PD-9, PD-11) of one item { pair, rule, stats, q } (adjustRun in miner-assoc.js works on these items as they are: it needs rule.ok and stats.p) from the run parameters only:
// q_max (q below it) and direction_min (the larger of direction_share and 1 - direction_share at or above it, a number above 0.5 and at most 1; a demo value passed in, never hard-coded). Both pass = supported, exactly one = weak, neither = unsupported,
// a pair that did not pass the small-cell rule = insufficient_data. These describe order of recording in this dataset, crude and unadjusted: an association in time, never a cause. A masked view must not show direction_share, ratio or p while a class is hidden.
// Row O1: windows and follow-up outcomes (plan CS2, CS3, PD-24), pure like part 1a. windowOf(spec) turns a window name (same_encounter, same_day, d7, d30, d90, d180, d365, lifetime) or a custom whole number of days into the window of cascade-time.js.
// followOutcome(a, bEvents, windowSpec, lastDated) gives ONE patient with A one of the six outcomes of cascade-time.js (b_after_in_window, b_before_a, same_time, no_b_follow_up_ok, insufficient_follow_up, unknown); the rules live there and are not copied. Events are { t, t_precision, encounter_id? }.
// tallyOutcomes(list) counts a list of outcomes (all six, never merged, plus n). outcomeTable(counts, opts) is the display: with opts.mask (the default) every count under 5 shows as '<5' and the totals and shares are left out (null) whenever one is hidden (PD-10).
// with_follow_up = b_after_in_window + no_b_follow_up_ok (patients whose follow-up was long enough to see a B); share_b_after = b_after_in_window / with_follow_up, a crude share in this dataset, not a risk and not a cause (PD-9).
// B before A, same time, insufficient follow-up and unknown stay out of that share and stay in the table. Missing data is never a negative finding: an unknown or short follow-up is not "no B".
// Row O1b: outcomeCountsQuery / outcomeCountsOf / outcomeCounts give the SQL counts of the six outcomes of ONE ordered pair from cce_<batch> (see the block above them).
// Self-test: node miner-seq.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { MIN_CELL, hide } = require('./cascade-strength');
const { signTest } = require('./stats');

const CLASSES = ['a_then_b', 'b_then_a', 'same_day', 'neither', 'no_time', 'kind_mismatch', 'too_coarse'];
const USABLE = ['a_then_b', 'b_then_a', 'same_day', 'neither'];
const PRECISIONS = ['year', 'month', 'day', 'instant'];
const KINDS = ['effective', 'onset', 'recorded', 'encounter'];
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const whole = (x, lo) => Number.isInteger(x) && x >= lo;
function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

// Whole days since 1970-01-01 for 'YYYY-MM-DD' (the first 10 characters of t); refuses a text that is not a real calendar date.
function dayNumber(t, who) {
  const m = typeof t === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(t) : null;
  if (!m) bad(`${who}.t must be a date text like 2018-06-01`);
  const d = new Date(0); d.setUTCFullYear(+m[1], +m[2] - 1, +m[3]);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) bad(`${who}.t is not a real calendar date`);
  return Math.round(d.getTime() / 86400000);
}

function readTime(x, who) {
  if (x === null || x === undefined) return null;
  if (!isObj(x)) bad(`${who} must be { t, kind, precision } or null`);
  if (x.t === null || x.t === undefined) return { missing: true };
  if (!KINDS.includes(x.kind)) bad(`${who}.kind must be one of ${KINDS.join(', ')}`);
  if (!PRECISIONS.includes(x.precision)) bad(`${who}.precision must be one of ${PRECISIONS.join(', ')}`);
  return { kind: x.kind, precision: x.precision, t: x.t };
}

function classifyOrder(firstA, firstB, params) {
  const p = isObj(params) ? params : {};
  if (!whole(p.window_days, 1)) bad('params.window_days must be a whole number, 1 or more');
  const a = readTime(firstA, 'firstA'), b = readTime(firstB, 'firstB');
  if (a === null || b === null || a.missing || b.missing) return 'no_time';
  if (a.kind !== b.kind) return 'kind_mismatch';
  if (['year', 'month'].includes(a.precision) || ['year', 'month'].includes(b.precision)) return 'too_coarse';
  const diff = dayNumber(b.t, 'firstB') - dayNumber(a.t, 'firstA');   // days from A to B
  if (diff === 0) return 'same_day';
  if (Math.abs(diff) > p.window_days) return 'neither';
  return diff > 0 ? 'a_then_b' : 'b_then_a';
}

function tallyOrder(classes) {
  if (!Array.isArray(classes)) bad('classes must be a list');
  const out = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  classes.forEach((c, i) => { if (!CLASSES.includes(c)) bad(`classes[${i}] is not a known class`); out[c] += 1; });
  return { ...out, n: classes.length, usable: USABLE.reduce((s, c) => s + out[c], 0) };
}

const isStr = (x) => typeof x === 'string' && x.trim() !== '';

function seqCountsQuery(batch, pair, params) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  if (!isObj(pair)) bad('the pair must be an object with a and b');
  for (const side of ['a', 'b']) {
    const e = pair[side];
    if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`pair.${side} needs a system and a code`);
    if (e.value_rule !== undefined || e.min_episodes !== undefined) bad(`pair.${side}: value rules and episode counts are not supported for counts yet`);
  }
  if (pair.window !== undefined) bad('pair.window is not supported: the window is params.window_days');
  if (pair.a.system === pair.b.system && pair.a.code === pair.b.code) bad('a and b must be different elements');
  const p = isObj(params) ? params : {};
  if (!whole(p.window_days, 1)) bad('params.window_days must be a whole number, 1 or more');
  const first = (sys, code) => `SELECT DISTINCT ON (patient) patient, t, t_kind, t_precision FROM cce_${batch}
    WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown' AND system = ${sys} AND code = ${code}
    ORDER BY patient, (t IS NULL), left(t, 10), t, t_kind, t_precision`;
  const text = `WITH pt AS (SELECT patient FROM cce_${batch} WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown' GROUP BY patient),
fa AS (${first('$1', '$2')}),
fb AS (${first('$3', '$4')}),
j AS (SELECT fa.t AS ta, fa.t_kind AS ka, fa.t_precision AS pa, fb.t AS tb, fb.t_kind AS kb, fb.t_precision AS pb FROM fa JOIN fb USING (patient)),
c AS (SELECT CASE
    WHEN ta IS NULL OR tb IS NULL THEN 'no_time'
    WHEN ka IS DISTINCT FROM kb THEN 'kind_mismatch'
    WHEN pa IN ('year', 'month') OR pb IN ('year', 'month') THEN 'too_coarse'
    WHEN left(tb, 10)::date = left(ta, 10)::date THEN 'same_day'
    WHEN abs(left(tb, 10)::date - left(ta, 10)::date) > $5::int THEN 'neither'
    WHEN left(tb, 10)::date > left(ta, 10)::date THEN 'a_then_b'
    ELSE 'b_then_a' END AS cls FROM j)
SELECT (SELECT count(*) FROM pt)::int AS n, count(*)::int AS both_present,
  ${CLASSES.map((k) => `(count(*) FILTER (WHERE cls = '${k}'))::int AS ${k}`).join(',\n  ')}
FROM c`;
  return { text, values: [pair.a.system, pair.a.code, pair.b.system, pair.b.code, p.window_days] };
}

// The one answer row, checked: whole numbers, the seven classes add up to both_present, and both_present is not more than n.
function seqCountsOf(row) {
  if (!isObj(row)) bad('the count query gave no row');
  const out = {};
  for (const k of ['n', 'both_present', ...CLASSES]) { const v = Number(row[k]); if (!whole(v, 0)) bad(`count ${k} is not a whole number`); out[k] = v; }
  if (CLASSES.reduce((s, k) => s + out[k], 0) !== out.both_present) bad('the classes do not add up to the patients that have both elements');
  if (out.both_present > out.n) bad('more patients have both elements than there are patients');
  return out;
}

async function seqCounts(db, batch, pair, params) {
  const q = seqCountsQuery(batch, pair, params);
  const r = await db.query(q.text, q.values);
  return seqCountsOf(r.rows[0]);
}

function applyOrderCellRule(counts, params, opts) {
  const c = seqCountsOf(counts), p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {};
  if (!whole(p.min_exposed, 1)) bad('params.min_exposed must be a whole number, 1 or more');
  if (p.min_cell !== undefined && !whole(p.min_cell, 1)) bad('params.min_cell must be a whole number, 1 or more');
  const minCell = Math.max(MIN_CELL, p.min_cell === undefined ? MIN_CELL : p.min_cell), mask = o.mask !== false;
  const ordered = c.a_then_b + c.b_then_a, usable = USABLE.reduce((sum, k) => sum + c[k], 0), unusable = c.no_time + c.kind_mismatch + c.too_coarse;
  const reasons = [];
  if (usable < p.min_exposed) reasons.push('too_few_usable');
  if (ordered < minCell) reasons.push('small_key_cell');
  const hidden = mask && CLASSES.some((k) => c[k] < MIN_CELL);   // only a count under 5 is hidden in the display (PD-10); a higher minimum cell still blocks the statistics
  const table = Object.fromEntries(CLASSES.map((k) => [k, mask ? hide(c[k]) : c[k]]));
  const ok = reasons.length === 0;
  return { ok, status: ok ? null : 'insufficient_data', reasons, min_exposed: p.min_exposed, min_cell: minCell, table, n: c.n,
    both_present: hidden ? null : c.both_present, usable: hidden ? null : usable, ordered: hidden ? null : ordered,
    unusable_share: hidden || c.both_present === 0 ? null : unusable / c.both_present,
    cells: ok ? { a_then_b: c.a_then_b, b_then_a: c.b_then_a, same_day: c.same_day, neither: c.neither } : null };
}

function seqStats(ready) {
  if (!isObj(ready) || ready.ok !== true || !isObj(ready.cells)) bad('seqStats needs a pair that passed the small-cell rule (applyOrderCellRule ok: true)');
  const { a_then_b: ab, b_then_a: ba, same_day, neither } = ready.cells;
  for (const [k, v] of Object.entries({ a_then_b: ab, b_then_a: ba, same_day, neither })) if (!whole(v, 0)) bad(`cells.${k} must be a whole number, 0 or more`);
  const ordered = ab + ba;
  if (ordered < 1) bad('seqStats needs at least one ordered pair');
  const share = ab / ordered;
  return { cells: { a_then_b: ab, b_then_a: ba, same_day, neither }, ordered, direction_share: share, ratio: ba === 0 ? null : ab / ba,
    p: Math.min(1, signTest(ab, ba)), p_method: 'sign_test_exact', direction: share > 0.5 ? 'a_first' : share < 0.5 ? 'b_first' : 'balanced', ties_left_out: same_day };
}

function seqStatus(result, params) {
  if (!isObj(result) || !isObj(result.rule)) bad('result needs a pair, rule, stats and q (an adjustRun item)');
  const p = isObj(params) ? params : {};
  if (typeof p.q_max !== 'number' || !(p.q_max > 0 && p.q_max <= 1)) bad('params.q_max must be a number above 0 and at most 1');
  if (typeof p.direction_min !== 'number' || !(p.direction_min > 0.5 && p.direction_min <= 1)) bad('params.direction_min must be a number above 0.5 and at most 1');
  const has = result.stats !== null && result.stats !== undefined;
  if (!has) {
    if (result.rule.ok === true) bad('a pair that passed the small-cell rule must have stats');
    return { status: 'insufficient_data', q_ok: null, direction_ok: null, reasons: Array.isArray(result.rule.reasons) ? [...result.rule.reasons] : [] };
  }
  if (result.rule.ok !== true || !isObj(result.stats)) bad('stats need a pair that passed the small-cell rule');
  const share = result.stats.direction_share;
  if (typeof result.q !== 'number' || !(result.q >= 0 && result.q <= 1)) bad('result.q must be a number from 0 to 1 (run adjustRun first)');
  if (typeof share !== 'number' || !(share >= 0 && share <= 1)) bad('stats.direction_share must be a number from 0 to 1');
  const q_ok = result.q < p.q_max, direction_ok = Math.max(share, 1 - share) >= p.direction_min, reasons = [];
  if (!q_ok) reasons.push('q_not_below_max');
  if (!direction_ok) reasons.push('direction_below_min');
  return { status: q_ok && direction_ok ? 'supported' : q_ok || direction_ok ? 'weak' : 'unsupported', q_ok, direction_ok, reasons };
}

// ---- Row O1: windows and follow-up outcomes ----
const CT = require('./cascade-time');
const OUTCOMES = CT.OUTCOMES;
function windowOf(spec) {
  try { return CT.windowOf(spec); } catch (e) { return bad(`unknown window: ${String(spec)}`); }
}
function followOutcome(a, bEvents, windowSpec, lastDated) {
  windowOf(windowSpec);
  if (a !== null && a !== undefined && !isObj(a)) bad('a must be an event or null');
  if (bEvents !== null && bEvents !== undefined && !Array.isArray(bEvents)) bad('bEvents must be a list');
  return CT.outcome(a || null, bEvents || [], windowSpec, lastDated || null);
}
function tallyOutcomes(list) {
  if (!Array.isArray(list)) bad('outcomes must be a list');
  const out = Object.fromEntries(OUTCOMES.map((k) => [k, 0]));
  list.forEach((k, i) => { if (!OUTCOMES.includes(k)) bad(`outcomes[${i}] is not a known outcome`); out[k] += 1; });
  return { ...out, n: list.length };
}
function outcomeTable(counts, opts) {
  const c = isObj(counts) ? counts : bad('counts must be an object'), o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  for (const k of OUTCOMES) if (!whole(c[k], 0)) bad(`counts.${k} must be a whole number, 0 or more`);
  if (!whole(c.n, 0) || OUTCOMES.reduce((sum, k) => sum + c[k], 0) !== c.n) bad('the six outcomes must add up to n');
  const hidden = mask && OUTCOMES.some((k) => c[k] < MIN_CELL), ready = c.b_after_in_window + c.no_b_follow_up_ok;
  return { table: Object.fromEntries(OUTCOMES.map((k) => [k, mask ? hide(c[k]) : c[k]])), n: c.n, with_follow_up: hidden ? null : ready,
    share_b_after: hidden || ready === 0 ? null : c.b_after_in_window / ready, insufficient_follow_up_share: hidden || c.n === 0 ? null : c.insufficient_follow_up / c.n };
}

// ---- Row O1b: SQL counts of the six outcomes of ONE ordered pair ----
// outcomeCountsQuery(batch, pair, params) follows cascade-time.js outcome() rule by rule, in SQL, for every patient with A. A is the patient's first dated A (a patient whose A rows have no usable time is 'unknown'); B events are all B rows;
// follow-up = from A to the patient's last dated element (any element of the patient in cce_<batch>). params.window is a window name or a whole number of days (windowOf); same_encounter compares the encounter of A and B, lifetime and same_encounter count follow-up as long enough.
// Times: a row is dated when t is a real date text; its period comes from its stated precision (instant 1 ms, day, month, year; UTC), as cce-time.js compare does. Day counts need both ends at day precision or finer, else the pair is unclear (-> unknown unless another B decides).
// One answer row { n (patients in the batch), with_a (patients with A), b_after_in_window, b_before_a, same_time, no_b_follow_up_ok, insufficient_follow_up, unknown }; the six add up to with_a. Parameterised ($1 to $6), SELECT only, no patient id, date or record leaves the database. Run it with the read-only pool.
// A and B are plain elements, as in seqCountsQuery. Known limit: a text that looks like a date but is not a real calendar day makes PostgreSQL refuse the cast (cce_<batch> is built from validated times); an instant without an offset is read in UTC.
function outcomeCountsQuery(batch, pair, params) {
  if (!validSuffix(batch)) bad('Invalid batch id');
  if (!isObj(pair)) bad('the pair must be an object with a and b');
  for (const side of ['a', 'b']) {
    const e = pair[side];
    if (!isObj(e) || !isStr(e.system) || !isStr(e.code)) bad(`pair.${side} needs a system and a code`);
    if (e.value_rule !== undefined || e.min_episodes !== undefined) bad(`pair.${side}: value rules and episode counts are not supported for counts yet`);
  }
  if (pair.window !== undefined) bad('pair.window is not supported: the window is params.window');
  if (pair.a.system === pair.b.system && pair.a.code === pair.b.code) bad('a and b must be different elements');
  const p = isObj(params) ? params : {};
  if (p.window === undefined || p.window === null) bad('params.window is required (a window name or a whole number of days)');
  const w = windowOf(p.window), mode = w === 'encounter' ? 'encounter' : w === Infinity ? 'lifetime' : 'days';
  const fine = (c) => `${c} IN ('day', 'instant')`;
  const text = `WITH base AS (SELECT patient, system, code, NULLIF(btrim(encounter), '') AS enc, t,
    COALESCE(t_precision, CASE length(t) WHEN 4 THEN 'year' WHEN 7 THEN 'month' WHEN 10 THEN 'day' ELSE 'instant' END) AS pr
  FROM cce_${batch} WHERE NULLIF(btrim(patient), '') IS NOT NULL AND patient <> 'unknown'),
ev0 AS (SELECT patient, system, code, enc, t, pr,
    (t IS NOT NULL AND t ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2}(T.*)?)?)?$' AND ((pr = 'year' AND length(t) >= 4) OR (pr = 'month' AND length(t) >= 7) OR (pr IN ('day', 'instant') AND length(t) >= 10))) AS dated
  FROM base),
ev AS (SELECT patient, system, code, enc, t, pr, dated, lo, lo + CASE pr WHEN 'instant' THEN interval '1 millisecond' WHEN 'day' THEN interval '1 day' WHEN 'month' THEN interval '1 month' ELSE interval '1 year' END AS hi
  FROM (SELECT *, CASE WHEN NOT dated THEN NULL WHEN pr = 'instant' THEN t::timestamptz AT TIME ZONE 'UTC' WHEN pr = 'day' THEN left(t, 10)::date::timestamp
      WHEN pr = 'month' THEN (left(t, 7) || '-01')::date::timestamp ELSE (left(t, 4) || '-01-01')::date::timestamp END AS lo FROM ev0) x),
pt AS (SELECT DISTINCT patient FROM base),
fa AS (SELECT DISTINCT ON (patient) patient, enc, pr, dated, lo, hi FROM ev WHERE system = $1 AND code = $2 ORDER BY patient, (NOT dated), lo, t),
lastd AS (SELECT DISTINCT ON (patient) patient, pr, lo FROM ev WHERE dated ORDER BY patient, lo DESC, (${fine('pr')}) DESC),
pr1 AS (SELECT fa.patient, fa.dated AS a_dated, fa.pr AS apr, fa.lo AS alo, fa.hi AS ahi, fa.enc AS aenc, b.dated AS b_dated, b.pr AS bpr, b.lo AS blo, b.hi AS bhi, b.enc AS benc, (b.patient IS NOT NULL) AS has_b
  FROM fa LEFT JOIN (SELECT * FROM ev WHERE system = $3 AND code = $4) b USING (patient)),
pr2 AS (SELECT *, (a_dated AND COALESCE(b_dated, false) AND ahi <= blo) AS b_later, (a_dated AND COALESCE(b_dated, false) AND bhi <= alo) AS b_earlier,
    (a_dated AND COALESCE(b_dated, false) AND ${fine('apr')} AND ${fine('bpr')}) AS fine_both FROM pr1),
pr3 AS (SELECT *, (fine_both AND NOT b_later AND NOT b_earlier AND alo::date = blo::date) AS simul,
    CASE WHEN fine_both THEN blo::date - alo::date END AS d FROM pr2),
pt3 AS (SELECT patient, bool_or(a_dated) AS a_dated, min(apr) AS apr, min(alo) AS alo,
    bool_or(COALESCE(b_later AND CASE $5::text WHEN 'encounter' THEN aenc IS NOT NULL AND aenc = benc WHEN 'lifetime' THEN d IS NOT NULL ELSE d IS NOT NULL AND d <= $6::int END, false)) AS in_win,
    bool_or(COALESCE(simul, false)) AS same, bool_or(COALESCE(b_earlier, false)) AS before_a,
    bool_or(COALESCE(a_dated AND b_dated AND NOT b_earlier AND NOT simul AND (NOT b_later OR ($5::text <> 'encounter' AND d IS NULL)), false)) AS unclear,
    bool_or(COALESCE(has_b AND NOT b_dated, false)) AS undated_b
  FROM pr3 GROUP BY patient),
c AS (SELECT CASE WHEN NOT pt3.a_dated THEN 'unknown' WHEN in_win THEN 'b_after_in_window' WHEN same THEN 'same_time' WHEN before_a THEN 'b_before_a' WHEN unclear OR undated_b THEN 'unknown'
    WHEN $5::text <> 'days' THEN 'no_b_follow_up_ok'
    WHEN (${fine('pt3.apr')}) AND (${fine('lastd.pr')}) AND lastd.lo::date - pt3.alo::date >= $6::int THEN 'no_b_follow_up_ok' ELSE 'insufficient_follow_up' END AS o
  FROM pt3 LEFT JOIN lastd USING (patient))
SELECT (SELECT count(*) FROM pt)::int AS n, count(*)::int AS with_a,
  ${OUTCOMES.map((k) => `(count(*) FILTER (WHERE o = '${k}'))::int AS ${k}`).join(',\n  ')}
FROM c`;
  return { text, values: [pair.a.system, pair.a.code, pair.b.system, pair.b.code, mode, mode === 'days' ? w : null] };
}

// The one answer row, checked, then shaped for outcomeTable: { six outcomes, n = patients with A, batch_n = patients in the batch }.
function outcomeCountsOf(row) {
  if (!isObj(row)) bad('the count query gave no row');
  const out = {};
  for (const k of ['n', 'with_a', ...OUTCOMES]) { const v = Number(row[k]); if (!whole(v, 0)) bad(`count ${k} is not a whole number`); out[k] = v; }
  if (OUTCOMES.reduce((s, k) => s + out[k], 0) !== out.with_a) bad('the outcomes do not add up to the patients that have A');
  if (out.with_a > out.n) bad('more patients have A than there are patients');
  return { ...Object.fromEntries(OUTCOMES.map((k) => [k, out[k]])), n: out.with_a, batch_n: out.n };
}

async function outcomeCounts(db, batch, pair, params) {
  const q = outcomeCountsQuery(batch, pair, params);
  const r = await db.query(q.text, q.values);
  return outcomeCountsOf(r.rows[0]);
}

module.exports = { outcomeCountsQuery, outcomeCountsOf, outcomeCounts, windowOf, followOutcome, tallyOutcomes, outcomeTable, OUTCOMES, classifyOrder, tallyOrder, dayNumber, seqCountsQuery, seqCountsOf, seqCounts, applyOrderCellRule, seqStats, seqStatus, CLASSES, USABLE };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const at = (t, kind = 'onset', precision = 'day') => ({ t, kind, precision });
  const W = { window_days: 30 };
  assert.strictEqual(classifyOrder(at('2018-01-01'), at('2018-01-20'), W), 'a_then_b');
  assert.strictEqual(classifyOrder(at('2018-01-20'), at('2018-01-01'), W), 'b_then_a');
  assert.strictEqual(classifyOrder(at('2018-01-01'), at('2018-01-01T23:00:00.000Z', 'onset', 'instant'), W), 'same_day');
  assert.strictEqual(classifyOrder(at('2018-01-01'), at('2018-01-31'), W), 'a_then_b');   // exactly the window
  assert.strictEqual(classifyOrder(at('2018-01-01'), at('2018-02-01'), W), 'neither');
  assert.strictEqual(classifyOrder(null, at('2018-01-01'), W), 'no_time');
  assert.strictEqual(classifyOrder(at('2018-01-01'), at('2018-01-02', 'effective'), W), 'kind_mismatch');
  assert.strictEqual(classifyOrder(at('2018-01-01', 'onset', 'month'), at('2018-03-01'), W), 'too_coarse');
  assert.throws(() => classifyOrder(at('2018-01-01'), at('2018-01-02'), {}), /window_days/);
  const t = tallyOrder(['a_then_b', 'a_then_b', 'same_day', 'no_time']);
  assert.deepStrictEqual([t.a_then_b, t.same_day, t.no_time, t.n, t.usable], [2, 1, 1, 4, 3]);
  const q = seqCountsQuery('demo', { a: { system: 'S', code: 'a' }, b: { system: 'S', code: 'b' } }, W);
  assert.ok(q.text.includes('FROM cce_demo') && q.values.length === 5 && !/INSERT|UPDATE|DELETE|DROP/i.test(q.text) && q.values[4] === 30);
  assert.deepStrictEqual(seqCountsOf({ n: 10, both_present: 3, a_then_b: 1, b_then_a: 1, same_day: 0, neither: 0, no_time: 1, kind_mismatch: 0, too_coarse: 0 }).both_present, 3);
  assert.throws(() => seqCountsOf({ n: 10, both_present: 3, a_then_b: 1, b_then_a: 1, same_day: 0, neither: 0, no_time: 0, kind_mismatch: 0, too_coarse: 0 }), /add up/);
  const base = { n: 100, both_present: 66, a_then_b: 30, b_then_a: 10, same_day: 5, neither: 5, no_time: 6, kind_mismatch: 5, too_coarse: 5 };
  const r0 = applyOrderCellRule(base, { min_exposed: 20 });
  assert.deepStrictEqual([r0.ok, r0.status, r0.cells.a_then_b, r0.ordered, r0.unusable_share], [true, null, 30, 40, 16 / 66]);
  const r1 = applyOrderCellRule({ ...base, a_then_b: 2, b_then_a: 1, both_present: 29, same_day: 5, neither: 5, no_time: 6, kind_mismatch: 5, too_coarse: 5 }, { min_exposed: 20 });
  assert.deepStrictEqual([r1.ok, r1.status, r1.reasons, r1.table.a_then_b, r1.both_present, r1.cells], [false, 'insufficient_data', ['too_few_usable', 'small_key_cell'], '<5', null, null]);
  const st = seqStats(r0), tie = seqStats({ ok: true, cells: { ...r0.cells, same_day: 99 } });
  assert.deepStrictEqual([st.ordered, st.direction_share, st.ratio, st.direction, st.p_method], [40, 0.75, 3, 'a_first', 'sign_test_exact']);
  assert.strictEqual(tie.p, st.p);   // ties are left out of the test
  assert.strictEqual(seqStatus({ pair: 'x', rule: { ok: true, reasons: [] }, stats: st, q: 0.01 }, { q_max: 0.05, direction_min: 0.7 }).status, 'supported');
  assert.strictEqual(seqStatus({ pair: 'x', rule: { ok: true, reasons: [] }, stats: st, q: 0.2 }, { q_max: 0.05, direction_min: 0.9 }).status, 'unsupported');
  console.log('miner-seq self-test ok');
}
