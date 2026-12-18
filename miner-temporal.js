// VibeRounds Pattern Analytics: temporal miner, part 1a (row C7a, plan 5.2, PD-12). Pure: no database, no patient data.
// patientWindows(anchor, values, params) puts the lab values of ONE patient into windows around that patient's first anchor event (a diagnosis, a drug start).
// anchor: { t, kind, precision } or null. values: list of { t, kind, precision, value, unit } (t as cce-time.js gives it, kind = t_kind). params (all passed in, nothing hard-coded):
//   window_days: whole number, 1 or more (a value counts when it is at most that many days from the anchor, inclusive);  unit: the one unit of this lab (text);
//   allow_kind_pairs: optional list of [anchorKind, valueKind] that the run explicitly allows to be compared, e.g. [['onset', 'effective']]. Without it only equal kinds are compared:
//   kinds are never merged or swapped silently (PD-12), so a cross-kind comparison is a visible, owner-reviewable choice of the run, not a rule hidden in the code.
// Order of checks for each value (first hit wins): no_value (value is null), unit_mismatch (units are never converted), no_time, kind_mismatch, too_coarse (precision year or month), then day precision on the calendar date (an instant counts by its UTC date):
// same day as the anchor -> at_anchor (neither before nor after); farther than window_days -> outside; earlier -> pre; later -> post. If the anchor itself is unusable
// (anchor_status no_anchor, anchor_no_time or anchor_too_coarse) nothing can be placed: every value is counted in unplaced and pre and post are null. Malformed input (bad kind, precision, date, value) is refused, not guessed.
// pre = the latest value before the anchor, post = the earliest after it, each { value, unit, days (distance from the anchor in days), tied } where tied is true when several values share that day and time text
// (then the smaller value is taken, a fixed rule, and tied says so). Returns { anchor_status, counts, unplaced, pre, post }. counts add up with unplaced to the number of values: no value is dropped without a count.
// Descriptive of order of recording in this dataset, crude and unadjusted: no cause is implied (PD-9). Rows C7b to C7d add the change summary, the aggregate SQL and the small-cell rule.
// Self-test: node miner-temporal.js --selftest
'use strict';

const { dayNumber } = require('./miner-seq');

const CLASSES = ['pre', 'at_anchor', 'post', 'outside', 'no_value', 'unit_mismatch', 'no_time', 'kind_mismatch', 'too_coarse'];
const PRECISIONS = ['year', 'month', 'day', 'instant'];
const KINDS = ['effective', 'onset', 'recorded', 'encounter'];
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const whole = (x, lo) => Number.isInteger(x) && x >= lo;
function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

function readParams(params) {
  const p = isObj(params) ? params : {};
  if (!whole(p.window_days, 1)) bad('params.window_days must be a whole number, 1 or more');
  if (!isStr(p.unit)) bad('params.unit must be the unit of the lab, as text');
  let allowed = [];
  if (p.allow_kind_pairs !== undefined) {
    if (!Array.isArray(p.allow_kind_pairs)) bad('params.allow_kind_pairs must be a list of [anchorKind, valueKind]');
    allowed = p.allow_kind_pairs.map((x, i) => {
      if (!Array.isArray(x) || x.length !== 2 || !KINDS.includes(x[0]) || !KINDS.includes(x[1])) bad(`params.allow_kind_pairs[${i}] must be [anchorKind, valueKind], each one of ${KINDS.join(', ')}`);
      return `${x[0]}|${x[1]}`;
    });
  }
  return { window: p.window_days, unit: p.unit, allowed: new Set(allowed) };
}

function readTime(x, who) {
  if (!isObj(x)) bad(`${who} must be { t, kind, precision }`);
  if (x.t === null || x.t === undefined) return { missing: true };
  if (!KINDS.includes(x.kind)) bad(`${who}.kind must be one of ${KINDS.join(', ')}`);
  if (!PRECISIONS.includes(x.precision)) bad(`${who}.precision must be one of ${PRECISIONS.join(', ')}`);
  return { kind: x.kind, precision: x.precision, t: x.t, day: dayNumber(x.t, who) };
}

function patientWindows(anchor, values, params) {
  const p = readParams(params);
  if (!Array.isArray(values)) bad('values must be a list');
  const counts = Object.fromEntries(CLASSES.map((c) => [c, 0]));
  const a = anchor === null || anchor === undefined ? null : (isObj(anchor) ? readTime(anchor, 'anchor') : bad('anchor must be { t, kind, precision } or null'));
  const items = values.map((v, i) => {
    if (!isObj(v)) bad(`values[${i}] must be an object`);
    if (v.value !== null && v.value !== undefined && (typeof v.value !== 'number' || !Number.isFinite(v.value))) bad(`values[${i}].value must be a finite number or null`);
    return v;
  });
  const anchorStatus = a === null ? 'no_anchor' : a.missing ? 'anchor_no_time' : ['year', 'month'].includes(a.precision) ? 'anchor_too_coarse' : 'ok';
  if (anchorStatus !== 'ok') {
    items.forEach((v, i) => { readTime(v, `values[${i}]`); });   // still refuse malformed input
    return { anchor_status: anchorStatus, counts, unplaced: items.length, pre: null, post: null };
  }
  const pre = [], post = [];
  items.forEach((v, i) => {
    const who = `values[${i}]`;
    if (v.value === null || v.value === undefined) { counts.no_value += 1; return; }
    if (v.unit !== p.unit) { counts.unit_mismatch += 1; return; }
    const t = readTime(v, who);
    if (t.missing) { counts.no_time += 1; return; }
    if (t.kind !== a.kind && !p.allowed.has(`${a.kind}|${t.kind}`)) { counts.kind_mismatch += 1; return; }
    if (['year', 'month'].includes(t.precision)) { counts.too_coarse += 1; return; }
    const diff = t.day - a.day;
    if (diff === 0) { counts.at_anchor += 1; return; }
    if (Math.abs(diff) > p.window) { counts.outside += 1; return; }
    const rec = { value: v.value, unit: v.unit, days: Math.abs(diff), tx: String(v.t) };
    if (diff < 0) { counts.pre += 1; pre.push(rec); } else { counts.post += 1; post.push(rec); }
  });
  const pick = (list, latest) => {
    if (!list.length) return null;
    const best = list.reduce((m, r) => (r.days < m ? r.days : m), Infinity), near = list.filter((r) => r.days === best);
    const key = (r) => r.tx, pickT = near.reduce((m, r) => (m === null ? key(r) : latest ? (key(r) > m ? key(r) : m) : (key(r) < m ? key(r) : m)), null);
    const tied = near.filter((r) => key(r) === pickT);
    return { value: Math.min(...tied.map((r) => r.value)), unit: tied[0].unit, days: best, tied: tied.length > 1 };
  };
  return { anchor_status: 'ok', counts, unplaced: 0, pre: pick(pre, true), post: pick(post, false) };
}

module.exports = { patientWindows, CLASSES };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const ev = (t, kind = 'onset', precision = 'day') => ({ t, kind, precision });
  const lab = (t, value, kind = 'onset', precision = 'day', unit = '%') => ({ t, kind, precision, value, unit });
  const P = { window_days: 30, unit: '%' };
  const r = patientWindows(ev('2018-06-01'), [lab('2018-05-20', 8.1), lab('2018-05-30', 7.9), lab('2018-06-01', 7.8), lab('2018-06-10', 7.0), lab('2018-09-01', 6.5), lab('2018-06-02', 7.2, 'onset', 'day', 'mmol/mol')], P);
  assert.deepStrictEqual([r.anchor_status, r.counts.pre, r.counts.at_anchor, r.counts.post, r.counts.outside, r.counts.unit_mismatch, r.unplaced], ['ok', 2, 1, 1, 1, 1, 0]);
  assert.deepStrictEqual([r.pre.value, r.pre.days, r.post.value, r.post.days], [7.9, 2, 7.0, 9]);
  assert.strictEqual(patientWindows(null, [lab('2018-05-20', 8)], P).unplaced, 1);
  assert.strictEqual(patientWindows(ev('2018-06-01'), [lab('2018-06-03', 8, 'effective')], P).counts.kind_mismatch, 1);
  assert.strictEqual(patientWindows(ev('2018-06-01'), [lab('2018-06-03', 8, 'effective')], { ...P, allow_kind_pairs: [['onset', 'effective']] }).counts.post, 1);
  console.log('miner-temporal self-test ok');
}
