// VibeRounds Pattern Analytics: sequence miner, part 1a (row C5a, plan 5.2, PD-12). Pure: no database, no patient data.
// classifyOrder(firstA, firstB, params) sorts ONE patient into one class from the first A and the first B. Each is { t, kind, precision } as cce-time.js gives it (t_kind as kind), or null.
// params.window_days: a whole number, 1 or more, passed in (a demo value, never hard-coded here). Question: did B come after A within the window (A then B), or A after B within it (B then A)?
// Order of checks (first hit wins): a missing element or time -> no_time; different time kinds -> kind_mismatch (kinds are never merged or swapped, PD-12);
// precision year or month -> too_coarse (a day cannot be told); then the comparison is at DAY precision on the calendar date (an instant counts by its UTC date):
// same calendar day -> same_day (never "before" or "after"); B later than A by 1..window_days days -> a_then_b; A later than B by 1..window_days -> b_then_a; farther apart -> neither.
// tallyOrder(classes) counts a list of classes (strings from classifyOrder) and returns every class, n, and usable (the four classes that have a comparison). The counts describe order in this dataset: an association in time, not a cause (PD-9).
// Row C5b adds the count SQL, C5c the small-cell rule, C6 the direction ratio and sign test.
// Self-test: node miner-seq.js --selftest
'use strict';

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

module.exports = { classifyOrder, tallyOrder, dayNumber, CLASSES, USABLE };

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
  console.log('miner-seq self-test ok');
}
