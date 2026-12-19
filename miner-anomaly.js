// VibeRounds Pattern Analytics: unexpected and rare pairs, part 1a (row C9a, plan 5.2, PD-9). Pure: no database, no patient data, no new SQL.
// pairExpected(ready) works on ONE pair that passed applyCellRule (miner-assoc.js, ok: true), using the 2x2 patient counts of pairCounts (C3b).
// Cells: a = both, b = A only, c = B only, d = neither; n = a + b + c + d. Expected counts come from the marginals: expected a = (a + b)(a + c) / n; the other three cells likewise.
// residual = (observed a - expected a) / sqrt(expected a): the Pearson standardised residual of the "both" cell. direction: 'more' (together more often than expected), 'less', or 'as_expected' (equal).
// low_expected is true when any of the four expected cells is under 5 (the residual is then a weak guide, and later rows list such items after the others).
// These describe counts in this dataset: descriptive, no cause, a lead to look at and never a finding (PD-9). Ranking and the multiple-testing step are C9b, rare combinations C9c, the small-cell display rule C9d.
// Row C9b: rankUnexpected(items, params) lists the pairs that occur together more or less often than expected. items: one per candidate pair, { pair, rule: applyCellRule result } (pair is { a, b } of { system, code }, or a text key).
// A pair is TESTED when rule.ok is true; the others are counted as untested with their reasons and never enter the multiple-testing count. For every tested pair: pairExpected (C9a), Fisher exact p (stats.js), and q by Benjamini-Hochberg over ALL tested pairs (PD-11),
// whether or not they are kept, so the list never makes q look better. Kept: abs residual at least params.min_residual and q below params.q_max. Rank: abs residual high to low, then key; items with low_expected are flagged and listed after the others (same order).
// Cap: params.max_items; truncated says if the cap cut the list. All thresholds are passed in (demo values live in the run, never here). Returns { tests, untested, kept, truncated, items }. Counts are the plain cells: the small-cell display rule for these items is C9d. Input is not changed.
// Row C9c: rareCombinations(items, params) lists pairs of COMMON elements that are seen together far less than expected. items: one per candidate pair, { pair, counts } with the raw 2x2 patient counts of pairCounts (n, both, a_only, b_only, neither).
// Raw counts, not an applyCellRule result: a rare pair has a small "both" cell by definition, which the small-cell rule would turn away. Hiding small cells in what is shown is C9d, not here. No p value or q is worked out: this is a lead list, never a finding.
// A pair is listed when both elements are common (patients with A, and with B, each at least params.min_exposed), expected = A x B / n is at least params.min_expected, and observed both is at most params.rare_ratio x expected.
// both = 0 is marked never_together. Rank: expected minus observed, high to low, then key. Cap: params.max_items (truncated says if it cut). Returns { examined, listed, truncated, items }. Input is not changed.
// Row C9d: applyAnomalyCellRule(item, params, opts) is the small-cell rule (PD-10) on ONE listed item (from rankUnexpected or rareCombinations). The minimum cell is never under MIN_CELL (5); params.min_cell may raise it.
// With opts.mask (the default), a cell under the minimum shows '<5' in table, and when any cell is hidden everything that would give it away is hidden too (null): total, expected, expected_cells, residual, p, q, gap, ratio, exposed counts,
// low_expected and never_together (a never-together flag says the count is 0). The item stays LISTED: key, pair, direction and table remain, so a rare pair with a hidden observed count is still a lead. Only the owner's own signed-in view may pass mask: false.
// Returns a new object { key, pair, direction, table, hidden (names of hidden cells), masked, ...the numbers above }; the input is not changed.
// Row C10: patientOutliers(items, params, opts) finds patients whose single number is far from the rest: a lab VALUE (kind 'value') or an INTERVAL in days between two events (kind 'interval'). Robust scale: median and MAD (stats.js robustZ, MAD x 1.4826).
// items: { id, value, unit } one per patient (id is the caller's opaque reference). params: kind, unit (all values must carry it; others are counted unit_mismatch, never converted; for 'interval' the unit is 'days' and a negative value is refused),
// z_min (flag when abs robust z is at least this), min_n (usable patients needed; never under MIN_CELL), max_items. No defaults here: demo values live in the run.
// status: 'ok'; 'insufficient_data' (fewer usable patients than the minimum); 'no_spread' (MAD is 0, so there is no scale and nobody is flagged). The result is a lead: result = 'needs_investigation', never a finding, and nothing here says why a value is far out.
// Patient-level detail is the owner's: with opts.mask (the default) no id, value, median, MAD or z leaves; only counts, and any count under 5 shows '<5' (examined is left out when a component is hidden). Only the owner's own signed-in view may pass mask: false.
// Self-test: node miner-anomaly.js --selftest
'use strict';

const { fisherExact, bhFdr, median, mad, robustZ } = require('./stats');
const { countsOf } = require('./miner-assoc');
const { MIN_CELL, hide } = require('./cascade-strength');

const LOW_EXPECTED = 5;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const SAME = 1e-9;   // relative tolerance for "as expected" (floating point only)

function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

function pairExpected(ready) {
  if (!isObj(ready) || ready.ok !== true || !isObj(ready.cells)) bad('pairExpected needs a pair that passed the small-cell rule (applyCellRule ok: true)');
  const { a, b, c, d } = ready.cells;
  if (![a, b, c, d].every((x) => Number.isInteger(x) && x >= 0)) bad('pairExpected: cells must be whole numbers, 0 or more');
  const n = a + b + c + d;
  if (n < 1) bad('pairExpected: no patients');
  const row1 = a + b, row2 = c + d, col1 = a + c, col2 = b + d;
  const expected = { a: row1 * col1 / n, b: row1 * col2 / n, c: row2 * col1 / n, d: row2 * col2 / n };
  if (!(expected.a > 0)) bad('pairExpected: expected count of the both cell is zero');   // cannot happen after the small-cell rule (every cell at least 5)
  const residual = (a - expected.a) / Math.sqrt(expected.a);
  const direction = Math.abs(a - expected.a) <= SAME * expected.a ? 'as_expected' : a > expected.a ? 'more' : 'less';
  const low_expected = Object.values(expected).some((x) => x < LOW_EXPECTED);
  return { cells: { a, b, c, d }, n, observed: a, expected: expected.a, expected_cells: expected, residual, direction, low_expected };
}

const C = (x, y) => (x < y ? -1 : x > y ? 1 : 0);   // byte order, like COLLATE "C"
const el = (e) => `${e.system}|${e.code}`;
function keyOf(pair) {
  if (typeof pair === 'string' && pair.trim() !== '') return pair;
  if (isObj(pair) && isObj(pair.a) && isObj(pair.b)) { const x = el(pair.a), y = el(pair.b); return C(x, y) <= 0 ? `${x}~${y}` : `${y}~${x}`; }
  return bad('each item needs a pair ({ a, b } of system and code, or a text key)');
}

function rankUnexpected(items, params) {
  const p = isObj(params) ? params : {};
  if (!Array.isArray(items)) bad('items must be a list');
  if (typeof p.min_residual !== 'number' || !(p.min_residual >= 0)) bad('params.min_residual must be a number, 0 or more');
  if (typeof p.q_max !== 'number' || !(p.q_max > 0 && p.q_max <= 1)) bad('params.q_max must be a number above 0 and up to 1');
  if (!Number.isInteger(p.max_items) || p.max_items < 1) bad('params.max_items must be a whole number, 1 or more');
  const tested = [], untested = [];
  for (const it of items) {
    if (!isObj(it) || !isObj(it.rule)) bad('each item needs { pair, rule }');
    const key = keyOf(it.pair);
    if (it.rule.ok === true) tested.push({ pair: it.pair, key, e: pairExpected(it.rule) });
    else untested.push({ pair: it.pair, key, reasons: Array.isArray(it.rule.reasons) ? it.rule.reasons.slice() : [] });
  }
  const ps = tested.map((t) => fisherExact(t.e.cells.a, t.e.cells.b, t.e.cells.c, t.e.cells.d));
  const qs = bhFdr(ps);
  const rows = tested.map((t, i) => ({ pair: t.pair, key: t.key, cells: t.e.cells, n: t.e.n, observed: t.e.observed, expected: t.e.expected, residual: t.e.residual,
    direction: t.e.direction, low_expected: t.e.low_expected, p: ps[i], q: qs[i] }));
  const kept = rows.filter((r) => Math.abs(r.residual) >= p.min_residual && r.q < p.q_max);
  kept.sort((x, y) => (x.low_expected - y.low_expected) || (Math.abs(y.residual) - Math.abs(x.residual)) || C(x.key, y.key));
  return { tests: tested.length, untested, kept: kept.length, truncated: kept.length > p.max_items, items: kept.slice(0, p.max_items) };
}

function rareCombinations(items, params) {
  const p = isObj(params) ? params : {};
  if (!Array.isArray(items)) bad('items must be a list');
  if (!Number.isInteger(p.min_exposed) || p.min_exposed < 1) bad('params.min_exposed must be a whole number, 1 or more');
  if (typeof p.rare_ratio !== 'number' || !(p.rare_ratio >= 0 && p.rare_ratio <= 1)) bad('params.rare_ratio must be a number from 0 to 1');
  if (typeof p.min_expected !== 'number' || !(p.min_expected > 0)) bad('params.min_expected must be a number above 0');
  if (!Number.isInteger(p.max_items) || p.max_items < 1) bad('params.max_items must be a whole number, 1 or more');
  const found = [];
  for (const it of items) {
    if (!isObj(it) || !isObj(it.counts)) bad('each item needs { pair, counts }');
    const key = keyOf(it.pair), c = countsOf(it.counts);
    const exposedA = c.both + c.a_only, exposedB = c.both + c.b_only;
    if (exposedA < p.min_exposed || exposedB < p.min_exposed) continue;
    const expected = exposedA * exposedB / c.n;
    if (!(expected >= p.min_expected) || !(c.both <= p.rare_ratio * expected)) continue;
    found.push({ pair: it.pair, key, cells: { a: c.both, b: c.a_only, c: c.b_only, d: c.neither }, n: c.n, observed: c.both, expected, gap: expected - c.both,
      ratio: c.both / expected, never_together: c.both === 0, exposed_a: exposedA, exposed_b: exposedB });
  }
  found.sort((x, y) => (y.gap - x.gap) || C(x.key, y.key));
  return { examined: items.length, listed: found.length, truncated: found.length > p.max_items, items: found.slice(0, p.max_items) };
}

const GIVES_AWAY = ['n', 'observed', 'expected', 'expected_cells', 'residual', 'p', 'q', 'gap', 'ratio', 'exposed_a', 'exposed_b', 'low_expected', 'never_together'];

function applyAnomalyCellRule(item, params, opts) {
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {};
  if (!isObj(item) || !isObj(item.cells)) bad('applyAnomalyCellRule needs a listed item with cells');
  if (p.min_cell !== undefined && (!Number.isInteger(p.min_cell) || p.min_cell < 1)) bad('params.min_cell must be a whole number, 1 or more');
  const cells = item.cells, names = ['a', 'b', 'c', 'd'];
  if (!names.every((k) => Number.isInteger(cells[k]) && cells[k] >= 0)) bad('item cells must be whole numbers, 0 or more');
  const minCell = Math.max(MIN_CELL, p.min_cell === undefined ? MIN_CELL : p.min_cell), mask = o.mask !== false;
  const hidden = mask ? names.filter((k) => cells[k] < minCell) : [];
  const out = { ...item };
  out.table = Object.fromEntries(names.map((k) => [k, hidden.includes(k) ? '<5' : cells[k]]));
  delete out.cells;
  if (hidden.length) for (const k of GIVES_AWAY) out[k] = null;
  out.hidden = hidden; out.masked = mask; out.min_cell = minCell;
  return out;
}

function patientOutliers(items, params, opts) {
  const p = isObj(params) ? params : {}, o = isObj(opts) ? opts : {}, mask = o.mask !== false;
  if (!Array.isArray(items)) bad('items must be a list');
  if (p.kind !== 'value' && p.kind !== 'interval') bad("params.kind must be 'value' or 'interval'");
  if (typeof p.unit !== 'string' || p.unit.trim() === '') bad('params.unit must be a text');
  if (p.kind === 'interval' && p.unit !== 'days') bad("an interval is counted in 'days'");
  if (typeof p.z_min !== 'number' || !(p.z_min > 0)) bad('params.z_min must be a number above 0');
  if (!Number.isInteger(p.min_n) || p.min_n < 1) bad('params.min_n must be a whole number, 1 or more');
  if (!Number.isInteger(p.max_items) || p.max_items < 1) bad('params.max_items must be a whole number, 1 or more');
  const minN = Math.max(MIN_CELL, p.min_n), counts = { examined: items.length, usable: 0, no_value: 0, unit_mismatch: 0 }, use = [];
  items.forEach((it, i) => {
    if (!isObj(it) || typeof it.id !== 'string' || it.id.trim() === '') bad(`items[${i}] needs an id`);
    if (it.value !== null && it.value !== undefined && (typeof it.value !== 'number' || !Number.isFinite(it.value))) bad(`items[${i}].value must be a finite number or null`);
    if (it.value === null || it.value === undefined) { counts.no_value += 1; return; }
    if (it.unit !== p.unit) { counts.unit_mismatch += 1; return; }
    if (p.kind === 'interval' && it.value < 0) bad(`items[${i}].value is a negative interval`);
    use.push(it);
  });
  counts.usable = use.length;
  let status = 'ok', med = null, spread = null, flagged = [];
  if (use.length < minN) status = 'insufficient_data';
  else {
    const xs = use.map((u) => u.value);
    med = median(xs); spread = mad(xs);
    if (!spread) status = 'no_spread';
    else flagged = use.map((u) => ({ id: u.id, value: u.value, z: robustZ(u.value, xs) })).filter((r) => Math.abs(r.z) >= p.z_min)
      .map((r) => ({ ...r, direction: r.z > 0 ? 'high' : 'low' })).sort((x, y) => (Math.abs(y.z) - Math.abs(x.z)) || C(x.id, y.id));
  }
  const base = { kind: p.kind, unit: p.unit, result: 'needs_investigation', status, min_n: minN };
  if (!mask) return { ...base, masked: false, counts, flagged: flagged.length, truncated: flagged.length > p.max_items, median: med, mad: spread, items: flagged.slice(0, p.max_items) };
  const small = counts.no_value < MIN_CELL || counts.unit_mismatch < MIN_CELL;
  return { ...base, masked: true, counts: { examined: small ? null : counts.examined, usable: hide(counts.usable), no_value: hide(counts.no_value), unit_mismatch: hide(counts.unit_mismatch) },
    flagged: hide(flagged.length), truncated: null, median: null, mad: null, items: null };
}

module.exports = { pairExpected, rankUnexpected, rareCombinations, applyAnomalyCellRule, patientOutliers, keyOf, LOW_EXPECTED };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const { applyCellRule } = require('./miner-assoc');
  const ready = (both, a_only, b_only, neither) => applyCellRule({ n: both + a_only + b_only + neither, both, a_only, b_only, neither }, { min_exposed: 5 });
  const hi = pairExpected(ready(20, 10, 5, 45));          // expected 30 * 25 / 80 = 9.375
  assert.ok(Math.abs(hi.expected - 9.375) < 1e-12 && Math.abs(hi.residual - 10.625 / Math.sqrt(9.375)) < 1e-12);
  assert.deepStrictEqual([hi.direction, hi.low_expected, hi.n, hi.observed], ['more', false, 80, 20]);
  const lo = pairExpected(ready(10, 20, 30, 40));         // expected 30 * 40 / 100 = 12
  assert.ok(Math.abs(lo.expected - 12) < 1e-12 && Math.abs(lo.residual + 2 / Math.sqrt(12)) < 1e-12);
  assert.strictEqual(lo.direction, 'less');
  assert.strictEqual(pairExpected(ready(5, 5, 5, 200)).low_expected, true);
  assert.throws(() => pairExpected(ready(2, 28, 5, 45)), /small-cell/);
  const mk = (k, ...c) => ({ pair: k, rule: ready(...c) });
  const rk = rankUnexpected([mk('w', 10, 20, 20, 40), mk('lo', 5, 5, 5, 200), mk('less', 5, 35, 35, 25), mk('more', 30, 10, 10, 50), mk('small', 2, 28, 5, 45)], { min_residual: 2, q_max: 0.05, max_items: 10 });
  assert.deepStrictEqual([rk.tests, rk.untested.length, rk.items.map((i) => i.key)], [4, 1, ['more', 'less', 'lo']]);
  const raw = (k, both, a_only, b_only, neither) => ({ pair: k, counts: { n: both + a_only + b_only + neither, both, a_only, b_only, neither } });
  const rc = rareCombinations([raw('never', 0, 40, 40, 20), raw('few', 2, 38, 38, 22), raw('fine', 16, 24, 24, 36), raw('uncommon', 0, 5, 40, 55)], { min_exposed: 20, rare_ratio: 0.25, min_expected: 5, max_items: 10 });
  assert.deepStrictEqual([rc.items.map((i) => i.key), rc.items[0].never_together], [['never', 'few'], true]);
  const mr = applyAnomalyCellRule(rc.items[0], {});
  assert.deepStrictEqual([mr.table.a, mr.hidden, mr.n, mr.expected, mr.never_together, mr.key], ['<5', ['a'], null, null, null, 'never']);
  assert.strictEqual(applyAnomalyCellRule(rc.items[0], {}, { mask: false }).table.a, 0);
  const vals = [10, 11, 12, 13, 14, 15, 16, 17, 100].map((v, i) => ({ id: `p${i}`, value: v, unit: 'mg' }));
  const po = patientOutliers(vals, { kind: 'value', unit: 'mg', z_min: 3.5, min_n: 5, max_items: 5 }, { mask: false });
  assert.deepStrictEqual([po.status, po.median, po.mad, po.items.map((i) => i.id), po.items[0].direction, po.result], ['ok', 14, 2, ['p8'], 'high', 'needs_investigation']);
  assert.strictEqual(patientOutliers(vals, { kind: 'value', unit: 'mg', z_min: 3.5, min_n: 5, max_items: 5 }).items, null);
  console.log('miner-anomaly self-test ok');
}
