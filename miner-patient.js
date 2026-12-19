// VibeRounds Pattern Analytics: patient anomalies, rare combination and rapid lab change (row Q2, plan CS3 capability F, PD-26). Pure: no database, no new SQL.
// PD-26: association mining and patient anomaly detection are separate operations; one patient is never a population finding. So every result here has scope 'patient', population_finding false,
// result 'needs_investigation', and none of the population fields (no p, q, lift, status, supported). Nothing here can be passed to rankUnexpected or the registry as a finding, and nothing says why a patient is flagged.
// patientRareCombinations(patients, rare, params, opts): patients are { id, elements } (elements: list of 'system|code' keys the patient has); rare is the items list of rareCombinations (miner-anomaly.js C9c), each with pair { a, b } of { system, code }.
// A patient is flagged when they hold BOTH elements of a rare pair. params.max_items caps the list. Result: { scope, kind: 'rare_combination', flagged (patients), pairs_checked, truncated, items: [{ id, pairs: [pair keys] }] }.
// rapidLabChange(items, params, opts): items are { id, readings: [{ t (date, YYYY-MM-DD), value, unit }] }. Per patient, the rate of change per day between two readings in params.unit whose gap is from params.min_gap_days to params.max_gap_days
// (a different unit is skipped and counted, never converted); the patient's largest absolute rate stands for them. Those rates go through patientOutliers (median and MAD, C10) with kind 'value', unit '<unit>/day'.
// params: unit, min_gap_days (above 0), max_gap_days, z_min, min_n (never under MIN_CELL), max_items. No defaults here: demo values live in the run. A patient with no pair of readings in range is counted as no_pair.
// Small cells (PD-10): with opts.mask (the default) no id, value, rate, median or MAD leaves; only counts, each under 5 shown as '<5'. Only the owner's own signed-in view may pass mask: false. Input is not changed.
// Row Q3a: comparableGroup(target, patients, params, opts) picks the REFERENCE group for one patient: the other patients of the same sex and age band (stratumOf of miner-unexpected.js, age at params.as_of), and with params.match_encounters
// true also the same encounter-count band (ENC_BANDS of cascade-strata.js). patients and target are { id, birth, gender, encounters (a count, only needed to match encounters) }. The target is never in its own reference; a repeated id is refused.
// A target with no usable age or sex (or no encounter count when matching) has no stratum: status 'target_unknown', nobody is guessed into a group. A reference under params.min_reference (never under MIN_CELL) is status 'insufficient_reference'.
// Result: { scope 'patient', population_finding false, kind 'comparable_group', status, stratum, size, ids }. With opts.mask (the default) size shows '<5' when under 5 and ids are null; only the owner's own signed-in view may pass mask: false.
// Row Q3b: trajectoryDifference(target, reference, params) compares ONE patient's course of a lab with the reference patients' (the group of comparableGroup, Q3a). target and reference items are { id, readings: [{ t, value, unit }] }.
// Course = change from the patient's FIRST reading in params.unit (other units skipped and never converted; a reading with a bad date is skipped). At each of params.offsets (days after the first reading) a patient's change is taken from the reading
// nearest that day within params.tolerance_days (the first reading itself never counts). At an offset the target's change is set against the reference median and MAD (robust z, stats.js): status 'ok', 'target_no_reading', 'insufficient_reference'
// (fewer reference patients with a reading there than params.min_points, never under MIN_CELL), or 'no_spread' (MAD 0). flagged: any offset with abs z at least params.z_min; largest: the offset with the largest abs z. No defaults here: demo values live in the run.
// The detail (target change, median, MAD) is the owner's; patientTrajectory (Q3c) shapes the masked view. Scope 'patient', never a population finding (PD-26): no p, no q. Input is not changed.
// Row Q3c: patientTrajectory(target, patients, params, opts) joins the two: comparableGroup (Q3a) picks the reference, trajectoryDifference (Q3b) compares. target and patients are { id, birth, gender, encounters, readings }.
// params: those of both rows (as_of, min_reference, match_encounters, unit, offsets, tolerance_days, z_min, min_points). When the group is not 'ok' (target_unknown, insufficient_reference) nothing is compared and status says why.
// Result: { scope 'patient', population_finding false, result 'needs_investigation', kind 'trajectory', status ('ok' or the group's status), stratum, reference_size, offsets_compared, flagged, items }. No p, no q, no reason why (PD-26).
// With opts.mask (the default) only counts leave: reference_size and offsets_compared show '<5' when under 5, and flagged, stratum and items are null (a yes or no on one patient is patient detail). Only the owner's own signed-in view may pass mask: false: then flagged
// and items (per offset: offset, status, target_change, median, mad, z, direction, reference_n) are given. Input is not changed.
// Self-test: node miner-patient.js --selftest
'use strict';

const { patientOutliers, keyOf } = require('./miner-anomaly');
const { MIN_CELL, hide } = require('./cascade-strength');
const { stratumOf } = require('./miner-unexpected');
const { median, mad, robustZ } = require('./stats');
const { ENC_BANDS } = require('./cascade-strata');

const DAY = 86400000;
const C = (x, y) => (x < y ? -1 : x > y ? 1 : 0);   // byte order, like COLLATE "C"
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const el = (e) => `${e.system}|${e.code}`;
function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }
const dayOf = (t) => { const s = typeof t === 'string' ? t : ''; const v = /^\d{4}-\d{2}-\d{2}/.test(s) ? Date.parse(s.slice(0, 10)) : NaN; return Number.isFinite(v) ? v : null; };
const PATIENT = { scope: 'patient', population_finding: false, result: 'needs_investigation' };

function patientRareCombinations(patients, rare, params, opts) {
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  if (!Array.isArray(patients)) bad('patients must be a list');
  if (!Array.isArray(rare)) bad('rare must be the items list of rareCombinations');
  if (!Number.isInteger(p.max_items) || p.max_items < 1) bad('params.max_items must be a whole number, 1 or more');
  const pairs = rare.map((r) => { if (!isObj(r) || !isObj(r.pair) || !isObj(r.pair.a) || !isObj(r.pair.b)) bad('each rare item needs pair { a, b }'); return { key: keyOf(r.pair), a: el(r.pair.a), b: el(r.pair.b) }; });
  const seen = new Set(), found = [];
  for (const [i, pt] of patients.entries()) {
    if (!isObj(pt) || typeof pt.id !== 'string' || pt.id.trim() === '' || !Array.isArray(pt.elements)) bad(`patients[${i}] needs an id and a list of elements`);
    if (seen.has(pt.id)) bad(`patient ${pt.id} is listed twice`);
    seen.add(pt.id);
    const has = new Set(pt.elements), held = pairs.filter((x) => has.has(x.a) && has.has(x.b)).map((x) => x.key).sort(C);
    if (held.length) found.push({ id: pt.id, pairs: held });
  }
  found.sort((x, y) => (y.pairs.length - x.pairs.length) || C(x.id, y.id));
  const base = { ...PATIENT, kind: 'rare_combination', pairs_checked: pairs.length, masked: mask };
  if (!mask) return { ...base, examined: patients.length, flagged: found.length, truncated: found.length > p.max_items, items: found.slice(0, p.max_items) };
  return { ...base, examined: null, flagged: hide(found.length), truncated: null, items: null };
}

function rapidLabChange(items, params, opts) {
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  if (!Array.isArray(items)) bad('items must be a list');
  if (typeof p.unit !== 'string' || p.unit.trim() === '') bad('params.unit must be a text');
  if (typeof p.min_gap_days !== 'number' || !(p.min_gap_days > 0)) bad('params.min_gap_days must be a number above 0');
  if (typeof p.max_gap_days !== 'number' || !(p.max_gap_days >= p.min_gap_days)) bad('params.max_gap_days must be a number, at least min_gap_days');
  const seen = new Set(), rates = [], c = { examined: items.length, no_pair: 0, unit_skipped: 0, bad_date: 0 };
  for (const [i, it] of items.entries()) {
    if (!isObj(it) || typeof it.id !== 'string' || it.id.trim() === '' || !Array.isArray(it.readings)) bad(`items[${i}] needs an id and a list of readings`);
    if (seen.has(it.id)) bad(`patient ${it.id} is listed twice`);
    seen.add(it.id);
    const rs = [];
    for (const r of it.readings) {
      if (!isObj(r) || typeof r.value !== 'number' || !Number.isFinite(r.value)) bad(`items[${i}] has a reading without a finite value`);
      if (r.unit !== p.unit) { c.unit_skipped += 1; continue; }
      const d = dayOf(r.t);
      if (d === null) { c.bad_date += 1; continue; }
      rs.push({ d, v: r.value });
    }
    rs.sort((x, y) => x.d - y.d);
    let best = null;
    for (let x = 0; x < rs.length; x++) for (let y = x + 1; y < rs.length; y++) {
      const gap = (rs[y].d - rs[x].d) / DAY;
      if (gap < p.min_gap_days) continue;
      if (gap > p.max_gap_days) break;
      const rate = Math.abs(rs[y].v - rs[x].v) / gap;
      if (best === null || rate > best) best = rate;
    }
    if (best === null) c.no_pair += 1; else rates.push({ id: it.id, value: best, unit: `${p.unit}/day` });
  }
  const r = patientOutliers(rates, { kind: 'value', unit: `${p.unit}/day`, z_min: p.z_min, min_n: p.min_n, max_items: p.max_items }, { mask });
  const base = { ...PATIENT, kind: 'rapid_change', unit: r.unit, status: r.status, min_n: r.min_n, masked: mask };
  if (!mask) return { ...base, counts: { ...r.counts, ...c, examined: c.examined }, flagged: r.flagged, truncated: r.truncated, median: r.median, mad: r.mad, items: r.items };
  const small = c.no_pair < MIN_CELL || c.unit_skipped < MIN_CELL || c.bad_date < MIN_CELL;
  return { ...base, counts: { examined: small ? null : c.examined, usable: r.counts.usable, no_pair: hide(c.no_pair), unit_skipped: hide(c.unit_skipped), bad_date: hide(c.bad_date) },
    flagged: r.flagged, truncated: null, median: null, mad: null, items: null };
}

const encBand = (n) => { if (!Number.isInteger(n) || n < 0) return null; const b = ENC_BANDS.find(([lo, hi]) => n >= lo && n < hi); return b ? b[2] : null; };

function comparableGroup(target, patients, params, opts) {
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  if (!isObj(target) || typeof target.id !== 'string' || target.id.trim() === '') bad('target needs an id');
  if (!Array.isArray(patients)) bad('patients must be a list');
  if (typeof p.as_of !== 'string' || dayOf(p.as_of) === null) bad('params.as_of must be a date (YYYY-MM-DD)');
  if (!Number.isInteger(p.min_reference) || p.min_reference < 1) bad('params.min_reference must be a whole number, 1 or more');
  if (p.match_encounters !== undefined && typeof p.match_encounters !== 'boolean') bad('params.match_encounters must be true or false');
  const minRef = Math.max(MIN_CELL, p.min_reference), enc = p.match_encounters === true;
  const stratum = (x) => { const s = stratumOf(x, p.as_of); const e = enc ? encBand(x.encounters) : 'n/a'; return s.age_band === 'unknown' || s.sex === 'unknown' || e === null ? null : { key: enc ? `${s.key}|${e}` : s.key }; };
  const t = stratum(target), seen = new Set([target.id]), ids = [];
  for (const [i, x] of patients.entries()) {
    if (!isObj(x) || typeof x.id !== 'string' || x.id.trim() === '') bad(`patients[${i}] needs an id`);
    if (x.id === target.id) continue;
    if (seen.has(x.id)) bad(`patient ${x.id} is listed twice`);
    seen.add(x.id);
    const s = t && stratum(x);
    if (s && s.key === t.key) ids.push(x.id);
  }
  ids.sort(C);
  const status = !t ? 'target_unknown' : ids.length < minRef ? 'insufficient_reference' : 'ok';
  const base = { ...PATIENT, kind: 'comparable_group', status, stratum: t ? t.key : null, min_reference: minRef, masked: mask };
  return mask ? { ...base, size: hide(ids.length), ids: null } : { ...base, size: ids.length, ids };
}

function course(readings, unit) {
  const pts = [];
  for (const r of readings) { if (!isObj(r) || typeof r.value !== 'number' || !Number.isFinite(r.value)) bad('a reading needs a finite value'); const d = dayOf(r.t); if (r.unit === unit && d !== null) pts.push({ d, v: r.value }); }
  pts.sort((x, y) => x.d - y.d);
  return pts;
}
function changeAt(pts, offset, tol) {
  if (pts.length < 2) return null;
  const want = pts[0].d + offset * DAY;
  let best = null;
  for (const q of pts.slice(1)) { const gap = Math.abs(q.d - want); if (gap <= tol * DAY && (best === null || gap < best.gap)) best = { gap, v: q.v - pts[0].v }; }
  return best === null ? null : best.v;
}

function trajectoryDifference(target, reference, params) {
  const p = isObj(params) ? params : {};
  if (!isObj(target) || typeof target.id !== 'string' || target.id.trim() === '' || !Array.isArray(target.readings)) bad('target needs an id and a list of readings');
  if (!Array.isArray(reference)) bad('reference must be a list');
  if (typeof p.unit !== 'string' || p.unit.trim() === '') bad('params.unit must be a text');
  if (!Array.isArray(p.offsets) || !p.offsets.length || !p.offsets.every((x) => typeof x === 'number' && x > 0)) bad('params.offsets must be a list of days, each above 0');
  if (typeof p.tolerance_days !== 'number' || !(p.tolerance_days >= 0)) bad('params.tolerance_days must be a number, 0 or more');
  if (typeof p.z_min !== 'number' || !(p.z_min > 0)) bad('params.z_min must be a number above 0');
  if (!Number.isInteger(p.min_points) || p.min_points < 1) bad('params.min_points must be a whole number, 1 or more');
  const minPts = Math.max(MIN_CELL, p.min_points), seen = new Set([target.id]), refs = [];
  for (const [i, x] of reference.entries()) {
    if (!isObj(x) || typeof x.id !== 'string' || x.id.trim() === '' || !Array.isArray(x.readings)) bad(`reference[${i}] needs an id and a list of readings`);
    if (seen.has(x.id)) bad(`patient ${x.id} is listed twice (or is the target)`);
    seen.add(x.id);
    refs.push(course(x.readings, p.unit));
  }
  const tc = course(target.readings, p.unit);
  const offsets = p.offsets.map((offset) => {
    const tv = changeAt(tc, offset, p.tolerance_days);
    if (tv === null) return { offset, status: 'target_no_reading' };
    const xs = refs.map((r) => changeAt(r, offset, p.tolerance_days)).filter((v) => v !== null);
    if (xs.length < minPts) return { offset, status: 'insufficient_reference', reference_n: xs.length };
    const m = median(xs), sp = mad(xs);
    if (!sp) return { offset, status: 'no_spread', reference_n: xs.length };
    const z = robustZ(tv, xs);
    return { offset, status: 'ok', target_change: tv, median: m, mad: sp, z, direction: z > 0 ? 'high' : z < 0 ? 'low' : 'as_expected', reference_n: xs.length };
  });
  const ok = offsets.filter((o) => o.status === 'ok'), largest = ok.reduce((b, o) => (b === null || Math.abs(o.z) > Math.abs(b.z) ? o : b), null);
  return { ...PATIENT, kind: 'trajectory_difference', unit: p.unit, min_points: minPts, offsets, compared: ok.length, flagged: ok.some((o) => Math.abs(o.z) >= p.z_min), largest };
}

function patientTrajectory(target, patients, params, opts) {
  const o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  if (!isObj(target) || !Array.isArray(patients)) bad('patientTrajectory needs a target and a list of patients');
  const g = comparableGroup(target, patients, params, { mask: false });
  let diff = null;
  if (g.status === 'ok') {
    const inGroup = new Set(g.ids);
    diff = trajectoryDifference({ id: target.id, readings: Array.isArray(target.readings) ? target.readings : [] }, patients.filter((x) => inGroup.has(x.id)).map((x) => ({ id: x.id, readings: Array.isArray(x.readings) ? x.readings : [] })), params);
  }
  const base = { ...PATIENT, kind: 'trajectory', status: g.status, masked: mask, reference_size: mask ? hide(g.size) : g.size, offsets_compared: diff ? (mask ? hide(diff.compared) : diff.compared) : null };
  if (mask) return { ...base, stratum: null, flagged: null, items: null };
  return { ...base, stratum: g.stratum, flagged: diff ? diff.flagged : null, items: diff ? diff.offsets : null };
}

module.exports = { patientRareCombinations, rapidLabChange, comparableGroup, trajectoryDifference, patientTrajectory };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const pair = { a: { system: 's', code: 'A' }, b: { system: 's', code: 'B' } };
  const pts = [{ id: 'p1', elements: ['s|A', 's|B'] }, { id: 'p2', elements: ['s|A'] }, { id: 'p3', elements: ['s|B', 's|A', 's|C'] }];
  const r = patientRareCombinations(pts, [{ pair }], { max_items: 5 }, { mask: false });
  assert.deepStrictEqual(r.items.map((i) => i.id), ['p1', 'p3']); assert.strictEqual(r.population_finding, false); assert.strictEqual(r.scope, 'patient');
  const m = patientRareCombinations(pts, [{ pair }], { max_items: 5 });
  assert.strictEqual(m.items, null); assert.strictEqual(m.flagged, '<5');
  const mk = (id, a, b) => ({ id, readings: [{ t: '2020-01-01', value: a, unit: 'mg' }, { t: '2020-01-03', value: b, unit: 'mg' }] });
  const lab = rapidLabChange([mk('a', 1, 2), mk('b', 1, 2.1), mk('c', 1, 1.9), mk('d', 1, 2), mk('e', 1, 2.2), mk('f', 1, 40), mk('g', 1, 1.8)], { unit: 'mg', min_gap_days: 1, max_gap_days: 7, z_min: 3.5, min_n: 5, max_items: 3 }, { mask: false });
  assert.deepStrictEqual(lab.items.map((i) => i.id), ['f']); assert.strictEqual(lab.kind, 'rapid_change');
  console.log('miner-patient.js selftest ok');
}
