// VibeRounds Pattern Analytics: patient anomalies, rare combination and rapid lab change (row Q2, plan CS3 capability F, PD-26). Pure: no database, no new SQL.
// PD-26: association mining and patient anomaly detection are separate operations; one patient is never a population finding. So every result here has scope 'patient', population_finding false,
// result 'needs_investigation', and none of the population fields (no p, q, lift, status, supported). Nothing here can be passed to rankUnexpected or the registry as a finding, and nothing says why a patient is flagged.
// patientRareCombinations(patients, rare, params, opts): patients are { id, elements } (elements: list of 'system|code' keys the patient has); rare is the items list of rareCombinations (miner-anomaly.js C9c), each with pair { a, b } of { system, code }.
// A patient is flagged when they hold BOTH elements of a rare pair. params.max_items caps the list. Result: { scope, kind: 'rare_combination', flagged (patients), pairs_checked, truncated, items: [{ id, pairs: [pair keys] }] }.
// rapidLabChange(items, params, opts): items are { id, readings: [{ t (date, YYYY-MM-DD), value, unit }] }. Per patient, the rate of change per day between two readings in params.unit whose gap is from params.min_gap_days to params.max_gap_days
// (a different unit is skipped and counted, never converted); the patient's largest absolute rate stands for them. Those rates go through patientOutliers (median and MAD, C10) with kind 'value', unit '<unit>/day'.
// params: unit, min_gap_days (above 0), max_gap_days, z_min, min_n (never under MIN_CELL), max_items. No defaults here: demo values live in the run. A patient with no pair of readings in range is counted as no_pair.
// Small cells (PD-10): with opts.mask (the default) no id, value, rate, median or MAD leaves; only counts, each under 5 shown as '<5'. Only the owner's own signed-in view may pass mask: false. Input is not changed.
// Self-test: node miner-patient.js --selftest
'use strict';

const { patientOutliers, keyOf } = require('./miner-anomaly');
const { MIN_CELL, hide } = require('./cascade-strength');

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

module.exports = { patientRareCombinations, rapidLabChange };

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
