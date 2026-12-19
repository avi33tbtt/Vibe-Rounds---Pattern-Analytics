// VibeRounds Pattern Analytics: numeric change relationships (row O6, plan CS3, PD-9, PD-10, PD-12). Pure: no database, no patient data leaves the functions as a list.
// Question: when the value of lab A changes within a patient, does the value of lab B change with it, across patients? Spearman (rank) and Pearson (linear) correlation of the two within-patient changes.
// Not a cause, not an effect of one lab on the other (PD-9): crude, unadjusted, descriptive of this dataset. A change of 0 is a change like any other (no tolerance here).
// numericChanges(patients, params): patients = one { a: { pre, post }, b: { pre, post } } per patient, each lab null (no values) or { pre, post }, each side null or { value, unit } (the pre and post that miner-temporal.js patientWindows gives, one per lab).
// params: { unit_a, unit_b } (text, required: the one unit of each lab). UNITS ARE CHECKED, NEVER CONVERTED: a value in any other unit refuses the call (as changeSummary does), so a mixed-unit change is never worked out.
// Change = post minus pre, rounded to 10 decimals. A patient is a pair only when BOTH labs have a change (both a pre and a post). Left out and counted, never dropped: only_a (A changed, B not), only_b, neither.
// n_patients = every entry; n_pairs + only_a + only_b + neither = n_patients. Returns { n_patients, n_pairs, only_a, only_b, neither, x, y } where x and y are the changes in patient order (internal: relation() drops them).
// pearson(x, y) and spearman(x, y): { n, r, p, ci95, p_method }. Spearman is Pearson on the ranks (ties get the average rank). p: two-sided t test with n-2 degrees of freedom (exact for Pearson under normal data, an approximation for Spearman;
// the method is named in p_method). ci95: Fisher z interval (standard error 1/sqrt(n-3); Spearman 1.06 times that, Fieller). With fewer than 3 pairs, or when x or y does not vary, r, p and ci95 are null with a reason (too_few, constant).
// relation(patients, params): numericChanges + both correlations, no per-patient data in the answer. applyNumericCellRule(result, params, opts) is the small-cell rule (PD-10), as applyTemporalCellRule:
// STATUS insufficient_data when n_pairs is under params.min_pairs (a whole number, 1 or more, never lower than MIN_CELL, 5) or a change does not vary (reason constant_change); every statistic null then.
// DISPLAY: with opts.mask (the default) a count under 5 shows as '<5' (a 0 too); when one is hidden n_patients and every statistic are null (they would give it away). Only the owner's own signed-in view may pass mask: false.
// Self-test: node miner-numeric.js --selftest
'use strict';

const { MIN_CELL, hide } = require('./cascade-strength');
const { Z95 } = require('./stats');

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const whole = (x, lo) => Number.isInteger(x) && x >= lo;
function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

function readSide(x, who, unit) {
  if (x === null || x === undefined) return null;
  if (!isObj(x) || typeof x.value !== 'number' || !Number.isFinite(x.value)) bad(`${who} must be null or { value, unit } with a finite number`);
  if (x.unit !== unit) bad(`${who}.unit must be ${unit} (units are never converted)`);
  return x.value;
}
function changeOf(x, who, unit) {
  if (x === null || x === undefined) return null;   // no value of this lab at all
  if (!isObj(x)) bad(`${who} must be { pre, post }`);
  const a = readSide(x.pre, `${who}.pre`, unit), b = readSide(x.post, `${who}.post`, unit);
  return a === null || b === null ? null : Math.round((b - a) * 1e10) / 1e10;
}

function numericChanges(patients, params) {
  const p = isObj(params) ? params : {};
  if (!isStr(p.unit_a) || !isStr(p.unit_b)) bad('params.unit_a and params.unit_b must be the units of the two labs, as text');
  if (!Array.isArray(patients)) bad('patients must be a list');
  const out = { n_patients: patients.length, n_pairs: 0, only_a: 0, only_b: 0, neither: 0, x: [], y: [] };
  patients.forEach((q, i) => {
    if (!isObj(q)) bad(`patients[${i}] must be { a, b }`);
    const x = changeOf(q.a, `patients[${i}].a`, p.unit_a), y = changeOf(q.b, `patients[${i}].b`, p.unit_b);
    if (x !== null && y !== null) { out.x.push(x); out.y.push(y); } else if (x !== null) out.only_a += 1; else if (y !== null) out.only_b += 1; else out.neither += 1;
  });
  out.n_pairs = out.x.length;
  return out;
}

function ranks(xs) {
  const idx = xs.map((v, i) => i).sort((i, j) => xs[i] - xs[j]), r = new Array(xs.length);
  for (let s = 0; s < idx.length;) {
    let e = s; while (e + 1 < idx.length && xs[idx[e + 1]] === xs[idx[s]]) e += 1;
    for (let k = s; k <= e; k++) r[idx[k]] = (s + e) / 2 + 1;
    s = e + 1;
  }
  return r;
}
function lgamma(z) {   // Lanczos approximation
  const c = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - lgamma(1 - z);
  z -= 1; let x = 0.99999999999980993; for (let i = 0; i < 8; i++) x += c[i] / (z + i + 1);
  const t = z + 7.5; return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
function betacf(a, b, x) {   // continued fraction of the incomplete beta (Lentz)
  const tiny = 1e-300; let c = 1, d = 1 - (a + b) * x / (a + 1); if (Math.abs(d) < tiny) d = tiny; d = 1 / d; let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m; let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny; c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny; d = 1 / d; h *= d * c;
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < tiny) d = tiny; c = 1 + aa / c; if (Math.abs(c) < tiny) c = tiny; d = 1 / d;
    const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}
function betaI(a, b, x) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
const none = (n, reason, method) => ({ n, r: null, p: null, ci95: null, p_method: method, reason });

function corr(x, y, method, factor) {
  const n = x.length;
  if (n < 3) return none(n, 'too_few', method);
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; sxy += (x[i] - mx) * (y[i] - my); }
  if (sxx === 0 || syy === 0) return none(n, 'constant', method);
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy))), df = n - 2;
  const p = Math.abs(r) === 1 ? 0 : Math.min(1, betaI(df / 2, 0.5, df / (df + (r * r * df) / (1 - r * r))));
  let ci = null;
  if (n > 3 && Math.abs(r) < 1) { const z = Math.atanh(r), se = factor / Math.sqrt(n - 3); ci = [Math.tanh(z - Z95 * se), Math.tanh(z + Z95 * se)]; }
  return { n, r, p, ci95: ci, p_method: method, reason: null };
}
function lists(x, y) {
  if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) bad('x and y must be lists of the same length');
  [...x, ...y].forEach((v) => { if (typeof v !== 'number' || !Number.isFinite(v)) bad('x and y must hold finite numbers'); });
}
function pearson(x, y) { lists(x, y); return corr(x, y, 't_test', 1); }
function spearman(x, y) { lists(x, y); return corr(ranks(x), ranks(y), 't_test_approx', Math.sqrt(1.06)); }

function relation(patients, params) {
  const c = numericChanges(patients, params), { x, y, ...counts } = c;
  return { ...counts, unit_a: params.unit_a, unit_b: params.unit_b, pearson: pearson(x, y), spearman: spearman(x, y) };
}

const SHOWN = ['n_pairs', 'only_a', 'only_b', 'neither'];
function applyNumericCellRule(result, params, opts) {
  if (!isObj(result) || !isObj(result.pearson) || !isObj(result.spearman)) bad('result must be a relation() result');
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {};
  if (!whole(p.min_pairs, 1)) bad('params.min_pairs must be a whole number, 1 or more');
  for (const k of ['n_patients', ...SHOWN]) if (!whole(result[k], 0)) bad(`count ${k} is not a whole number`);
  if (result.n_pairs + result.only_a + result.only_b + result.neither !== result.n_patients) bad('pairs and the left-out counts do not add up to the patients');
  const minPairs = Math.max(MIN_CELL, p.min_pairs), mask = o.mask !== false;
  const reasons = [...(result.n_pairs < minPairs ? ['too_few_pairs'] : []), ...(result.n_pairs >= minPairs && (result.pearson.reason === 'constant' || result.spearman.reason === 'constant') ? ['constant_change'] : [])];
  const ok = reasons.length === 0, hidden = mask && SHOWN.some((k) => result[k] < MIN_CELL), stats = ok && !hidden;
  const pick = (s) => (stats ? { n: s.n, r: s.r, p: s.p, ci95: s.ci95, p_method: s.p_method } : null);
  return { ok, status: ok ? null : 'insufficient_data', reasons, min_pairs: minPairs, unit_a: result.unit_a, unit_b: result.unit_b,
    table: Object.fromEntries(SHOWN.map((k) => [k, mask ? hide(result[k]) : result[k]])), n_patients: hidden ? null : result.n_patients,
    pearson: pick(result.pearson), spearman: pick(result.spearman), cells: ok ? { n_pairs: result.n_pairs } : null };
}

module.exports = { numericChanges, pearson, spearman, relation, applyNumericCellRule, ranks };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const x = [1, 2, 3, 4, 5], y = [2, 4, 5, 4, 5], pr = pearson(x, y);
  assert.ok(Math.abs(pr.r - 0.7745967) < 1e-6 && Math.abs(pr.p - 0.12402) < 1e-4, 'pearson r and p');
  assert.deepStrictEqual(ranks(y), [1, 2.5, 4.5, 2.5, 4.5]);
  assert.strictEqual(pearson([1, 2, 3], [3, 2, 1]).r, -1); assert.strictEqual(spearman([1, 2, 3, 4], [1, 4, 9, 16]).p, 0);
  assert.strictEqual(pearson([1, 2], [1, 2]).reason, 'too_few'); assert.strictEqual(pearson([1, 1, 1], [1, 2, 3]).reason, 'constant');
  const s = (a, b, ua = 'mg/dL', ub = '%') => ({ pre: a === null ? null : { value: a, unit: ua }, post: b === null ? null : { value: b, unit: ub } });
  assert.throws(() => numericChanges([{ a: s(1, 2, 'mg/dL', 'mmol/L'), b: null }], { unit_a: 'mg/dL', unit_b: '%' }), /never converted/);
  console.log('miner-numeric self-test ok');
}
