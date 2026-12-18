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
// Row C5c adds the small-cell rule, C6 the direction ratio and sign test.
// Self-test: node miner-seq.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');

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

module.exports = { classifyOrder, tallyOrder, dayNumber, seqCountsQuery, seqCountsOf, seqCounts, CLASSES, USABLE };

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
  console.log('miner-seq self-test ok');
}
