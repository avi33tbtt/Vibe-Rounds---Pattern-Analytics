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
// Descriptive of order of recording in this dataset, crude and unadjusted: no cause is implied (PD-9). Rows C7c and C7d add the aggregate SQL and the small-cell rule.
// changeSummary(pairs, params) (row C7b): pairs = one { pre, post } per patient, each side null or { value, unit } (the pre and post that patientWindows gives). params: unit (text, every value must be in it, units never converted);
//   tolerance: optional, 0 or more, default 0: a change whose size is at most the tolerance counts as unchanged. Change = post minus pre, rounded to 10 decimals so float noise cannot make a change.
// Only patients with BOTH a pre and a post value are pairs. Patients with only pre, only post or neither are counted (only_pre, only_post, neither), never dropped. n_patients = every entry.
// Quartiles: Q1 is the median of the lower half and Q3 of the upper half of the sorted changes; with an odd count the middle one is in neither half. With fewer than 2 pairs they are null (a fixed rule).
// up, down, unchanged count the pairs. The exact two-sided sign test (stats.js signTest) uses up against down only; unchanged pairs are left out and reported as ties_left_out, with n_tested = up + down. p is null when n_tested is 0.
// direction: up, down or balanced (up equals down) from the counts, null with no tested pair. Crude, unadjusted, descriptive of this dataset (PD-9): not an effect of anything.
// Self-test: node miner-temporal.js --selftest
'use strict';

const { dayNumber } = require('./miner-seq');
const { signTest, median } = require('./stats');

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

function readSide(x, who, unit) {
  if (x === null || x === undefined) return null;
  if (!isObj(x) || typeof x.value !== 'number' || !Number.isFinite(x.value)) bad(`${who} must be null or { value, unit } with a finite number`);
  if (x.unit !== unit) bad(`${who}.unit must be ${unit} (units are never converted)`);
  return x.value;
}

function changeSummary(pairs, params) {
  const p = isObj(params) ? params : {};
  if (!isStr(p.unit)) bad('params.unit must be the unit of the lab, as text');
  if (p.tolerance !== undefined && !(typeof p.tolerance === 'number' && Number.isFinite(p.tolerance) && p.tolerance >= 0)) bad('params.tolerance must be a number, 0 or more');
  const tol = p.tolerance === undefined ? 0 : p.tolerance;
  if (!Array.isArray(pairs)) bad('pairs must be a list');
  const out = { n_patients: pairs.length, n_pairs: 0, only_pre: 0, only_post: 0, neither: 0, up: 0, down: 0, unchanged: 0 };
  const changes = [];
  pairs.forEach((x, i) => {
    if (!isObj(x)) bad(`pairs[${i}] must be { pre, post }`);
    const a = readSide(x.pre, `pairs[${i}].pre`, p.unit), b = readSide(x.post, `pairs[${i}].post`, p.unit);
    if (a === null && b === null) { out.neither += 1; return; }
    if (b === null) { out.only_pre += 1; return; }
    if (a === null) { out.only_post += 1; return; }
    const d = Math.round((b - a) * 1e10) / 1e10;
    changes.push(d);
    if (Math.abs(d) <= tol) out.unchanged += 1; else if (d > 0) out.up += 1; else out.down += 1;
  });
  out.n_pairs = changes.length;
  const s = [...changes].sort((m, n) => m - n), h = s.length >> 1;
  out.median_change = median(changes);
  out.q1 = s.length < 2 ? null : median(s.slice(0, h));
  out.q3 = s.length < 2 ? null : median(s.slice(s.length - h));
  out.n_tested = out.up + out.down;
  out.ties_left_out = out.unchanged;
  out.p = out.n_tested === 0 ? null : Math.min(1, signTest(out.up, out.down));
  out.p_method = 'sign_test_exact';
  out.direction = out.n_tested === 0 ? null : out.up > out.down ? 'up' : out.up < out.down ? 'down' : 'balanced';
  return out;
}

module.exports = { patientWindows, changeSummary, CLASSES };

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
  const pr = (a, b) => ({ pre: a === null ? null : { value: a, unit: '%' }, post: b === null ? null : { value: b, unit: '%' } });
  const c = changeSummary([pr(8, 7), pr(9, 7.5), pr(7, 7), pr(7, 8), pr(8, null), pr(null, 6), pr(null, null)], { unit: '%' });
  assert.deepStrictEqual([c.n_patients, c.n_pairs, c.only_pre, c.only_post, c.neither, c.up, c.down, c.unchanged, c.n_tested], [7, 4, 1, 1, 1, 1, 2, 1, 3]);
  assert.deepStrictEqual([c.median_change, c.q1, c.q3, c.p], [-0.5, -1.25, 0.5, 1]);
  console.log('miner-temporal self-test ok');
}
