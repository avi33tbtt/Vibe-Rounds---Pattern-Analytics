// VibeRounds Pattern Analytics: unexpected pairs within age and sex strata, with novelty ranking (row Q1, plan CS3 capability E, PD-9, PD-10, PD-11). Pure: no database, no patient data, no new SQL.
// C9 (miner-anomaly.js) compares a pair with what the crude marginals expect. Age and sex can fake such a pair (old patients have both diagnoses), so Q1 asks the same question WITHIN strata and shows the crude answer beside it as the baseline.
// stratumOf(patient, asOf) gives the stratum of one patient: age band (AGE_BANDS of cascade-strata.js) and sex, joined as "<sex>|<age band>". A missing birth date or sex is "unknown", never guessed.
// stratifiedExpected(strata, params): strata is a list of { stratum, counts } with the patient 2x2 counts of one pair in each stratum (n, both, a_only, b_only, neither, as countsOf gives them).
// Per stratum: expected both = (both + a_only)(both + b_only) / n, hypergeometric variance (A)(not A)(B)(not B) / (n^2 (n - 1)). Summed over the strata that carry information:
// z = (observed - expected) / sqrt(variance), two-sided normal p (erfc of miner-assoc.js). A stratum under the minimum size (never under MIN_CELL, params.min_stratum_n may raise it) is LEFT OUT and counted as thin; a stratum where A or B is all or none
// carries no information (variance 0) and is counted as uninformative. The crude baseline is the same z on ALL strata pooled into one 2x2, so the two numbers differ only by the stratification. No default thresholds here: the run passes them in.
// rankUnexpectedStrata(items, params, opts): items are { pair, rule, strata } (rule: applyCellRule result of the pooled pair, as in rankUnexpected; strata as above). A pair is TESTED when rule.ok is true and at least one stratum carries information;
// q is Benjamini-Hochberg over ALL tested pairs (PD-11), kept or not. Kept: abs z at least params.min_z and q below params.q_max. params.q_tiers (ascending numbers) gives the evidence tier: the number of tiers whose cut the q does NOT beat, so tier 0 is the strongest.
// Rank: evidence tier first, then novelty (a pair not in params.known comes before a known one: known is a list of pair keys or { a, b } pairs the owner already has, for example from the registry; nothing is invented here, PD-8), then abs z high to low, then key. Cap: params.max_items.
// Each kept item says how the baseline compares: 'same' (crude and stratified agree), 'only_within_strata' (the strata show it, the crude pooled table does not). A pair the crude table flags but the strata do not is NOT listed as unexpected: it goes to
// result.explained (abs crude z at least min_z, abs stratified z under it), counted and listed, because age or sex explains it. Descriptive only: an association in this dataset, no cause, a lead and never a finding (PD-9). Input is not changed.
// Small cells (PD-10): with opts.mask (the default) a stratum shown with fewer than MIN_CELL patients, or fewer than MIN_CELL with both, shows '<5'; when any is hidden the item's n is hidden too. Only the owner's own signed-in view may pass mask: false.
// Self-test: node miner-unexpected.js --selftest
'use strict';

const { bhFdr } = require('./stats');
const { countsOf, erfc } = require('./miner-assoc');
const { keyOf } = require('./miner-anomaly');
const { MIN_CELL, hide } = require('./cascade-strength');
const { AGE_BANDS } = require('./cascade-strata');

const C = (x, y) => (x < y ? -1 : x > y ? 1 : 0);   // byte order, like COLLATE "C"
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const DAY = 86400000;

function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

const dayOf = (t) => { const s = typeof t === 'string' ? t.slice(0, 10) : ''; const v = /^\d{4}-\d{2}(-\d{2})?$/.test(s) ? Date.parse(s) : NaN; return Number.isFinite(v) ? v : null; };

function stratumOf(patient, asOf) {
  const p = isObj(patient) ? patient : {}, b = dayOf(p.birth), ref = dayOf(asOf);
  const age = b !== null && ref !== null && ref >= b ? (ref - b) / (365.25 * DAY) : null;
  const hit = age === null ? null : AGE_BANDS.find(([lo, hi]) => age >= lo && age < hi);
  const age_band = hit ? hit[2] : 'unknown', sex = p.gender ? String(p.gender).toLowerCase() : 'unknown';
  return { age_band, sex, key: `${sex}|${age_band}` };
}

const zOf = (obs, exp, v) => (v > 0 ? (obs - exp) / Math.sqrt(v) : null);
const pOf = (z) => (z === null ? null : Math.min(1, Math.max(0, erfc(Math.abs(z) / Math.SQRT2))));   // erfc is an approximation: keep p inside 0 to 1
const dirOf = (obs, exp) => (obs > exp ? 'more' : obs < exp ? 'less' : 'as_expected');

// One 2x2 (counts as countsOf gives them): observed both, expected both, hypergeometric variance. Variance is 0 when A or B is all or none.
function cellStats(c) {
  const A = c.both + c.a_only, B = c.both + c.b_only, n = c.n;
  const exp = n > 0 ? A * B / n : 0, v = n > 1 ? A * (n - A) * B * (n - B) / (n * n * (n - 1)) : 0;
  return { observed: c.both, expected: exp, variance: v };
}

function stratifiedExpected(strata, params) {
  const p = isObj(params) ? params : {};
  if (!Array.isArray(strata)) bad('strata must be a list');
  if (p.min_stratum_n !== undefined && (!Number.isInteger(p.min_stratum_n) || p.min_stratum_n < 1)) bad('params.min_stratum_n must be a whole number, 1 or more');
  const minN = Math.max(MIN_CELL, p.min_stratum_n === undefined ? MIN_CELL : p.min_stratum_n);
  const seen = new Set(), pooled = { n: 0, both: 0, a_only: 0, b_only: 0, neither: 0 };
  let observed = 0, expected = 0, variance = 0, used = 0, thin = 0, uninformative = 0;
  const rows = [];
  for (const s of strata) {
    if (!isObj(s) || typeof s.stratum !== 'string' || s.stratum === '' || !isObj(s.counts)) bad('each stratum needs { stratum, counts }');
    if (seen.has(s.stratum)) bad(`stratum ${s.stratum} is listed twice`);
    seen.add(s.stratum);
    const c = countsOf(s.counts);
    for (const k of Object.keys(pooled)) pooled[k] += c[k];
    const st = cellStats(c);
    let state = 'used';
    if (c.n < minN) { state = 'thin'; thin += 1; } else if (!(st.variance > 0)) { state = 'uninformative'; uninformative += 1; } else { observed += st.observed; expected += st.expected; variance += st.variance; used += 1; }
    rows.push({ stratum: s.stratum, n: c.n, both: c.both, state });
  }
  rows.sort((x, y) => C(x.stratum, y.stratum));
  const z = zOf(observed, expected, variance), cr = cellStats(pooled), crudeZ = zOf(cr.observed, cr.expected, cr.variance);
  return { observed, expected, variance, z, p: pOf(z), direction: used ? dirOf(observed, expected) : null, strata_used: used, thin, uninformative, strata: rows,
    crude: { observed: cr.observed, expected: cr.expected, z: crudeZ, p: pOf(crudeZ), direction: dirOf(cr.observed, cr.expected), n: pooled.n } };
}

function checkParams(p) {
  if (typeof p.min_z !== 'number' || !(p.min_z >= 0)) bad('params.min_z must be a number, 0 or more');
  if (typeof p.q_max !== 'number' || !(p.q_max > 0 && p.q_max <= 1)) bad('params.q_max must be a number above 0 and up to 1');
  if (!Number.isInteger(p.max_items) || p.max_items < 1) bad('params.max_items must be a whole number, 1 or more');
  if (!Array.isArray(p.q_tiers) || !p.q_tiers.every((x, i, a) => typeof x === 'number' && x > 0 && x <= 1 && (i === 0 || x > a[i - 1]))) bad('params.q_tiers must be a list of numbers above 0 and up to 1, ascending');
  if (p.known !== undefined && !Array.isArray(p.known)) bad('params.known must be a list of pair keys');
}

function rankUnexpectedStrata(items, params, opts) {
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  if (!Array.isArray(items)) bad('items must be a list');
  checkParams(p);
  const known = new Set((p.known || []).map(keyOf));
  const tested = [], untested = [];
  for (const it of items) {
    if (!isObj(it) || !isObj(it.rule)) bad('each item needs { pair, rule, strata }');
    const key = keyOf(it.pair);
    if (it.rule.ok !== true) { untested.push({ pair: it.pair, key, reasons: Array.isArray(it.rule.reasons) ? it.rule.reasons.slice() : [] }); continue; }
    const e = stratifiedExpected(it.strata, p);
    if (e.strata_used < 1 || e.z === null) { untested.push({ pair: it.pair, key, reasons: ['no stratum carries information (too small, or A or B is all or none in each)'] }); continue; }
    tested.push({ pair: it.pair, key, e });
  }
  const qs = bhFdr(tested.map((t) => t.e.p));
  const tier = (q) => p.q_tiers.filter((cut) => !(q < cut)).length;
  const cut = (z) => z !== null && Math.abs(z) >= p.min_z;
  const rows = tested.map((t, i) => ({ pair: t.pair, key: t.key, e: t.e, q: qs[i] }));
  const kept = rows.filter((r) => cut(r.e.z) && r.q < p.q_max).map((r) => ({
    pair: r.pair, key: r.key, direction: r.e.direction, observed: r.e.observed, expected: r.e.expected, z: r.e.z, p: r.e.p, q: r.q, evidence_tier: tier(r.q), novel: !known.has(r.key),
    baseline: { z: r.e.crude.z, p: r.e.crude.p, direction: r.e.crude.direction, compared: cut(r.e.crude.z) ? 'same' : 'only_within_strata' },
    n: r.e.crude.n, strata_used: r.e.strata_used, strata_left_out: { thin: r.e.thin, uninformative: r.e.uninformative }, strata: r.e.strata }));
  kept.sort((x, y) => (x.evidence_tier - y.evidence_tier) || (y.novel - x.novel) || (Math.abs(y.z) - Math.abs(x.z)) || C(x.key, y.key));
  const explained = rows.filter((r) => cut(r.e.crude.z) && !cut(r.e.z)).map((r) => ({ pair: r.pair, key: r.key, crude_z: r.e.crude.z, stratified_z: r.e.z, crude_direction: r.e.crude.direction }))
    .sort((x, y) => (Math.abs(y.crude_z) - Math.abs(x.crude_z)) || C(x.key, y.key));
  const items2 = kept.slice(0, p.max_items).map((k) => (mask ? maskItem(k) : k));
  return { tests: tested.length, untested, kept: kept.length, truncated: kept.length > p.max_items, items: items2, explained };
}

function maskItem(k) {
  let any = false;
  const strata = k.strata.map((s) => {
    const hn = s.n < MIN_CELL, hb = s.both < MIN_CELL;
    if (hn || hb) any = true;
    return { stratum: s.stratum, n: hide(s.n), both: hide(s.both), state: s.state };
  });
  return { ...k, strata, n: any ? null : k.n, masked: true, hidden_strata: any };
}

module.exports = { stratumOf, stratifiedExpected, rankUnexpectedStrata };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.deepStrictEqual(stratumOf({ birth: '1950-06-01', gender: 'Female' }, '2020-01-01'), { age_band: '65 and over', sex: 'female', key: 'female|65 and over' });
  assert.strictEqual(stratumOf({ birth: '1980-01-01', gender: 'male' }, '2020-01-01').key, 'male|18 to 44');
  assert.strictEqual(stratumOf({}, '2020-01-01').key, 'unknown|unknown');
  assert.strictEqual(stratumOf({ birth: '2030-01-01', gender: 'male' }, '2020-01-01').age_band, 'unknown');   // born after the reference date: no age, not guessed
  // Two strata, each exactly as expected inside (rates 0.5 and 0.5 both ways) but the pooled table is lopsided only if the strata differ: here they are equal, so crude and stratified agree.
  const e = stratifiedExpected([{ stratum: 'x', counts: { n: 40, both: 10, a_only: 10, b_only: 10, neither: 10 } }, { stratum: 'y', counts: { n: 40, both: 10, a_only: 10, b_only: 10, neither: 10 } }], {});
  assert.strictEqual(e.observed, 20); assert.strictEqual(e.expected, 20); assert.strictEqual(e.z, 0); assert.strictEqual(e.direction, 'as_expected');
  assert.throws(() => stratifiedExpected([{ stratum: 'x', counts: { n: 4, both: 1, a_only: 1, b_only: 1, neither: 1 } }, { stratum: 'x', counts: { n: 4, both: 1, a_only: 1, b_only: 1, neither: 1 } }], {}), /twice/);
  assert.throws(() => rankUnexpectedStrata([], { min_z: 2, q_max: 0.05, max_items: 5, q_tiers: [0.05, 0.01] }), /ascending/);
  console.log('miner-unexpected.js selftest ok');
}
