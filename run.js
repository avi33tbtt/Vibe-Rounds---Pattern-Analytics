// VibeRounds Pattern Analytics: discovery run, part 1 (row C11b, plan 5.2, PD-11). Pure: no database, no patient data.
// DEMO_PARAMS holds the demo values of every threshold, one block per kind. They are DEMO values for a prototype (PD-9): they are stored with every run, shown in the demo-value banner, and never hard-coded in a miner.
// Kinds: association, sequence, temporal, rate (event rate), unexpected, rare, outlier. Names are the ones the miners read (miner-assoc.js, miner-seq.js, miner-temporal.js, miner-anomaly.js).
// readRunParams(kinds, params) checks the whole parameter set of a run and returns what is stored with it: { kinds, params, demo_values, changed }.
// - params is { kind: { name: value } }; a block is read over the demo values of its kind. A name nobody reads, a kind that is not in the run's list, and a value out of range are refused, so a typo can never silently run on a default.
// - Data-specific settings have no demo value and must be given: temporal.unit (the lab unit), outlier.kind and outlier.unit. allow_kind_pairs is optional. They are not thresholds and never count as a change from the demo values.
// - demo_values is true when every threshold equals its demo value; changed lists the ones that do not, as 'kind.name'. The small-cell limits are never under 5 (cascade-strength.js MIN_CELL): a lower value is refused, not quietly raised.
// - Input is not changed; the result is a new object.
// Self-test: node run.js --selftest
'use strict';

const { MIN_CELL } = require('./cascade-strength');

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const bad = (msg) => { const e = new Error(msg); e.code = 'invalid'; throw e; };
const num = (x) => typeof x === 'number' && Number.isFinite(x);
const whole = (lo, hi = Infinity) => (x) => Number.isInteger(x) && x >= lo && x <= hi;
const range = (lo, hi, loOpen, hiOpen) => (x) => num(x) && (loOpen ? x > lo : x >= lo) && (hiOpen ? x < hi : x <= hi);
const text = (x) => typeof x === 'string' && x.trim() !== '';

// name: [check, message, demo value (undefined: no demo value)]
const SPEC = {
  association: {
    min_exposed: [whole(1), 'a whole number, 1 or more', 20], min_cell: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 5], q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05],
    lift_min: [range(1, Infinity, true, true), 'above 1', 1.5], lift_max: [range(0, 1, true, true), 'above 0 and below 1', 0.67], max_candidates: [whole(1, 20000), 'a whole number from 1 to 20000', 5000]
  },
  sequence: {
    min_exposed: [whole(1), 'a whole number, 1 or more', 20], min_cell: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 5], q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05],
    direction_min: [range(0.5, 1, true, false), 'above 0.5 and at most 1', 0.7], window_days: [whole(1), 'a whole number, 1 or more', 365], max_candidates: [whole(1, 20000), 'a whole number from 1 to 20000', 5000]
  },
  temporal: {
    window_days: [whole(1), 'a whole number, 1 or more', 365], min_pairs: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 20], tolerance: [range(0, Infinity, false, true), 'a number, 0 or more', 0],
    unit: [text, 'the unit of the lab, as text (no demo value)', undefined], allow_kind_pairs: [(x) => Array.isArray(x) && x.every((p) => Array.isArray(p) && p.length === 2 && p.every(text)), 'a list of [anchorKind, valueKind]', undefined]
  },
  rate: {
    window_days: [whole(1), 'a whole number, 1 or more', 365], min_usable_time_share: [range(0, 1, true, false), 'above 0 and at most 1', 0.7], min_usable: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 20],
    q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05], lift_min: [range(1, Infinity, true, true), 'above 1', 1.5], lift_max: [range(0, 1, true, true), 'above 0 and below 1', 0.67]
  },
  unexpected: {
    min_exposed: [whole(1), 'a whole number, 1 or more', 20], min_cell: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 5], min_residual: [range(0, Infinity, false, true), 'a number, 0 or more', 3],
    q_max: [range(0, 1, true, false), 'above 0 and at most 1', 0.05], max_items: [whole(1), 'a whole number, 1 or more', 100]
  },
  rare: {
    min_exposed: [whole(1), 'a whole number, 1 or more', 20], rare_ratio: [range(0, 1, false, false), 'from 0 to 1', 0.25], min_expected: [range(0, Infinity, true, true), 'above 0', 5],
    max_items: [whole(1), 'a whole number, 1 or more', 100]
  },
  outlier: {
    kind: [(x) => x === 'value' || x === 'interval', "'value' or 'interval' (no demo value)", undefined], unit: [text, 'the unit, as text (no demo value)', undefined], z_min: [range(0, Infinity, true, true), 'above 0', 3.5],
    min_n: [whole(MIN_CELL), `a whole number, ${MIN_CELL} or more`, 20], max_items: [whole(1), 'a whole number, 1 or more', 100]
  }
};
const KINDS = Object.freeze(Object.keys(SPEC));
const DEMO_PARAMS = Object.freeze(Object.fromEntries(KINDS.map((k) => [k, Object.freeze(Object.fromEntries(Object.entries(SPEC[k]).filter(([, v]) => v[2] !== undefined).map(([n, v]) => [n, v[2]])))])));
const DATA_SPECIFIC = new Set(['temporal.unit', 'temporal.allow_kind_pairs', 'outlier.kind', 'outlier.unit']);

function readRunParams(kinds, params) {
  if (!Array.isArray(kinds) || kinds.length === 0) bad('kinds must be a list with at least one kind');
  const seen = new Set();
  for (const k of kinds) {
    if (!KINDS.includes(k)) bad(`unknown kind '${k}' (one of ${KINDS.join(', ')})`);
    if (seen.has(k)) bad(`kind '${k}' is listed twice`);
    seen.add(k);
  }
  const given = params === undefined || params === null ? {} : params;
  if (!isObj(given)) bad('params must be an object with one block per kind');
  for (const k of Object.keys(given)) {
    if (!KINDS.includes(k)) bad(`params.${k} is not a kind`);
    if (!seen.has(k)) bad(`params.${k} is given but ${k} is not in this run's kinds`);
  }
  const out = {}, changed = [];
  for (const k of kinds) {
    const block = given[k] === undefined ? {} : given[k];
    if (!isObj(block)) bad(`params.${k} must be an object`);
    for (const n of Object.keys(block)) if (!SPEC[k][n]) bad(`params.${k}.${n} is not read by the ${k} miner`);
    const merged = { ...DEMO_PARAMS[k], ...block };
    for (const [n, [check, what, demo]] of Object.entries(SPEC[k])) {
      const v = merged[n];
      if (v === undefined) { if (demo === undefined && !(k === 'temporal' && n === 'allow_kind_pairs')) bad(`params.${k}.${n} is required: ${what}`); continue; }
      if (!check(v)) bad(`params.${k}.${n} must be ${what}`);
      if (demo !== undefined && v !== demo) changed.push(`${k}.${n}`);
    }
    out[k] = JSON.parse(JSON.stringify(merged));
  }
  return { kinds: [...kinds], params: out, demo_values: changed.length === 0, changed };
}

module.exports = { KINDS, DEMO_PARAMS, DATA_SPECIFIC, readRunParams };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const r = readRunParams(['association', 'temporal'], { temporal: { unit: 'mg/dL' } });
  assert.deepStrictEqual([r.demo_values, r.changed, r.params.association.q_max, r.params.temporal.unit, r.params.temporal.min_pairs], [true, [], 0.05, 'mg/dL', 20]);
  const c = readRunParams(['association'], { association: { q_max: 0.01 } });
  assert.deepStrictEqual([c.demo_values, c.changed], [false, ['association.q_max']]);
  assert.throws(() => readRunParams(['association'], { association: { q_mx: 0.01 } }), /not read/);
  assert.throws(() => readRunParams(['association'], { association: { min_cell: 3 } }), /5 or more/);
  assert.throws(() => readRunParams(['temporal'], {}), /unit is required/);
  assert.throws(() => Object.assign(DEMO_PARAMS.association, { q_max: 1 }), TypeError);
  console.log('run.js self-test ok');
}
