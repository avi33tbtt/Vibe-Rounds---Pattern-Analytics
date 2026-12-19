// VibeRounds Pattern Analytics: revalidation (plan 5.4, PD-7). Prototype, not for clinical use. Associations, not causal claims (PD-9).
// Row G1a (this part): the pure classifier. classify(previous, next, opts) compares two evidence results of the same pattern version (an earlier run and a new run on another dataset version).
//   previous, next: { stat_status, stats: { counts, effect, q } }, the masked evidence as saved (extra keys are ignored).
//   Returns { classification, reasons, delta }. classification is one of CLASSES:
//     remains_supported, weaker, unsupported, stronger_or_new_evidence, insufficient_data.
//   The new run's own status decides first: insufficient_data -> insufficient_data; unsupported -> unsupported; weak -> weaker; supported is then compared with the earlier run:
//   an earlier run that was not supported becomes stronger_or_new_evidence; a flipped direction becomes unsupported; otherwise the strength of the effect decides (opts.rel_tolerance, default 0.25).
//   Strength is |ln lift| (association) or |direction_share - 0.5| * 2 (sequence). A hidden or missing number (null, "<5", text) is never compared: that comparison gives insufficient_data (reason hidden_number).
//   delta holds from/to pairs as saved (hidden stays hidden); a change is worked out only where both numbers are real.
// Row G1b: recompute(db, batch, definition, opts) recomputes ONE saved definition (association or sequence of two steps) on one batch, with the existing miner helpers, and returns the evidence shape:
//   { kind, stat_status, stats: { counts, effect, q }, time_summary?, reasons, tests: 1 }. counts are the masked table (a count under 5 is "<5", PD-10); effect never carries the raw cells.
//   The definition is checked by pattern-def.js validate. What the count queries cannot do yet is refused with code 'unsupported_definition' and a plain reason (a cohort scope, a value rule, an episode count, an association window, a sequence with other than two steps or with max_gap_days).
//   Other kinds are refused with code 'no_recompute' (G1c adds anomaly and temporal). q comes from ONE test, so it equals p: it is not the q of a discovery run that tested many pairs.
//   opts: { mask (default true), direction_min (sequence only, default 0.7 as in a discovery run) }. db is a read-only pool: it only needs query(text, values). Heavy (it scans the batch): call it inside a job, never in a request (TRACKER rule 10).
// Row G1c adds the anomaly (mode pair, exactly two elements) and temporal definitions. These kinds have no supported or unsupported verdict (PD-9: a lead, never a finding), so their stat_status is
//   needs_investigation (the pair is listed as unexpected or rare, or the pairs pass the small-cell rule) or not_listed (anomaly, not listed) or insufficient_data. classify (G1a) does not judge these words yet: it returns insufficient_data (reason next_unreadable).
//   anomaly: the result also carries listed: { unexpected, rare }; thresholds are opts min_residual (3), rare_ratio (0.25), min_expected (5) as in a discovery run, with q_max, min_exposed and min_cell from the definition.
//   temporal: needs opts.unit (the lab's unit; a definition holds none), pre_days equal to post_days (the one window of the miner), opts.min_pairs (default 20). Mode patient (outliers) is refused with code no_recompute.
// Row G1d: revalidateVersion(db, pattern, previousEvidence, batch, opts) joins the two parts for ONE pattern version: recompute(pattern.definition) on the new batch, then classify(previousEvidence, new evidence).
//   pattern: an object with a `definition` (a registry version row works). previousEvidence: the evidence as saved for that version (stat_status and stats; extra keys are ignored).
//   Returns { evidence, classification, reasons, delta }: the new masked evidence run, one of CLASSES, the plain reason words and the from/to delta. It writes NOTHING (G2 stores it) and never touches the earlier run or its verification.
//   opts: rel_tolerance goes to classify; every other key goes to recompute (direction_min, unit, min_pairs, ...). mask cannot be turned off here: the result is stored and shown, so the small-cell rule always applies (PD-10).
//   A definition that cannot be recomputed is refused with the code recompute gives (unsupported_definition or no_recompute); G2 and the job turn that into a skipped item. A pattern that is gone in the new batch is classified unsupported (next_unsupported).
//   Anomaly and temporal results classify as insufficient_data (reason next_unreadable) until the owner decides how classify judges needs_investigation. Heavy: call it inside a job, never in a request (TRACKER rule 10).
//   Nothing here writes anything or calls a model.
// Self-test: node revalidate.js --selftest
'use strict';

const CLASSES = Object.freeze(['remains_supported', 'weaker', 'unsupported', 'stronger_or_new_evidence', 'insufficient_data']);
const STATUSES = Object.freeze(['supported', 'weak', 'unsupported', 'insufficient_data']);
const DEFAULT_REL_TOLERANCE = 0.25;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const real = (x) => typeof x === 'number' && Number.isFinite(x);
function bad(msg, code = 'invalid') { const e = new Error(msg); e.code = code; throw e; }

function readOpts(opts) {
  const o = opts === undefined ? {} : opts;
  if (!isObj(o)) bad('opts must be an object');
  for (const k of Object.keys(o)) if (k !== 'rel_tolerance') bad(`${k} is not an option`);
  const t = o.rel_tolerance === undefined ? DEFAULT_REL_TOLERANCE : o.rel_tolerance;
  if (!real(t) || !(t > 0 && t < 1)) bad('rel_tolerance must be a number above 0 and below 1');
  return { rel_tolerance: t };
}
function readEvidence(x, who) {
  if (!isObj(x)) bad(`${who} must be an evidence object`);
  const stats = isObj(x.stats) ? x.stats : {};
  return { status: typeof x.stat_status === 'string' && STATUSES.includes(x.stat_status) ? x.stat_status : null, counts: isObj(stats.counts) ? stats.counts : {}, effect: isObj(stats.effect) ? stats.effect : {}, q: stats.q === undefined ? null : stats.q };
}

// The strength of the effect as one number, or null when the evidence has no real number for it.
function strengthOf(effect) {
  if (real(effect.lift) && effect.lift > 0) return Math.abs(Math.log(effect.lift));
  if (real(effect.direction_share) && effect.direction_share >= 0 && effect.direction_share <= 1) return Math.abs(effect.direction_share - 0.5) * 2;
  return null;
}
// The direction as a word, or null when it cannot be read.
function directionOf(effect) {
  if (typeof effect.direction === 'string' && effect.direction) return effect.direction;
  if (real(effect.lift) && effect.lift > 0) return effect.lift >= 1 ? 'positive' : 'negative';
  if (real(effect.direction_share)) return effect.direction_share > 0.5 ? 'a_first' : effect.direction_share < 0.5 ? 'b_first' : 'balanced';
  return null;
}

function classify(previous, next, opts) {
  const { rel_tolerance } = readOpts(opts);
  const p = readEvidence(previous, 'previous'), n = readEvidence(next, 'next');
  const sp = strengthOf(p.effect), sn = strengthOf(n.effect), dp = directionOf(p.effect), dn = directionOf(n.effect);
  const both = (a, b) => ({ from: a === undefined ? null : a, to: b === undefined ? null : b });
  const counts = {};
  for (const k of new Set([...Object.keys(p.counts), ...Object.keys(n.counts)])) {
    const a = p.counts[k], b = n.counts[k], pair = both(a, b);
    if (real(a) && real(b)) pair.change = b - a;
    counts[k] = pair;
  }
  const delta = { status: both(p.status, n.status), strength: both(sp, sn), direction: both(dp, dn), q: both(p.q, n.q), counts };
  if (real(sp) && real(sn)) delta.strength.change = sp === 0 ? (sn === 0 ? 0 : null) : (sn - sp) / sp;
  const done = (classification, ...reasons) => ({ classification, reasons, delta });

  if (n.status === null) return done('insufficient_data', 'next_unreadable');
  if (n.status === 'insufficient_data') return done('insufficient_data', 'next_insufficient_data');
  if (n.status === 'unsupported') return done('unsupported', 'next_unsupported');
  if (n.status === 'weak') return done('weaker', p.status === 'weak' ? 'still_weak' : 'next_weak');
  // the new run is supported
  if (p.status === null) return done('insufficient_data', 'previous_unreadable');
  if (p.status !== 'supported') return done('stronger_or_new_evidence', 'newly_supported');
  if (dp !== null && dn !== null && dp !== dn) return done('unsupported', 'direction_changed');
  if (sp === null || sn === null) return done('insufficient_data', 'hidden_number');
  const change = sp === 0 ? (sn === 0 ? 0 : Infinity) : (sn - sp) / sp;
  if (change >= rel_tolerance) return done('stronger_or_new_evidence', 'strength_up');
  if (change <= -rel_tolerance) return done('weaker', 'strength_down');
  return done('remains_supported', 'strength_within_tolerance');
}

const DEFAULT_DIRECTION_MIN = 0.7;
// Refuse, in plain words, what the pair count queries cannot express yet.
function checkRecomputable(def) {
  const no = (m) => bad(m, 'unsupported_definition');
  const sc = def.scope || {};
  if (Object.keys(sc).length) no('A cohort scope cannot be recomputed yet.');
  const els = def.kind === 'association' ? [def.a, def.b] : def.kind === 'sequence' ? def.steps : def.kind === 'anomaly' ? (def.elements || []) : [def.anchor, def.measure];
  for (const e of els) { if (e.value_rule !== undefined) no('A value rule cannot be recomputed yet.'); if (e.min_episodes !== undefined) no('An episode count cannot be recomputed yet.'); }
  if (def.kind === 'association' && def.window !== undefined) no('An association window cannot be recomputed yet.');
  if (def.kind === 'sequence') {
    if (def.steps.length !== 2) no('Only a sequence of two steps can be recomputed yet.');
    if (def.max_gap_days !== undefined) no('A longest gap between steps cannot be recomputed yet.');
  }
  if (def.kind === 'anomaly' && (def.mode !== 'pair' || els.length !== 2)) no('Only a pair anomaly with exactly two elements can be recomputed yet.');
  if (def.kind === 'temporal' && def.pre_days !== def.post_days) no('Different days before and after cannot be recomputed yet (the miner has one window).');
}
// The masked effect: the statistics without the raw cells (the counts already carry the masked table).
const effectOf = (stats) => { if (!isObj(stats)) return {}; const { cells, ...rest } = stats; return rest; };

const LEAVE_OUT = ['pair', 'key', 'table', 'hidden', 'masked', 'min_cell', 'q', 'cells'];
async function recomputeAnomaly(db, batch, def, params, o, mask, A) {
  const Z = require('./miner-anomaly'), pair = { a: def.elements[0], b: def.elements[1] };
  const counts = await A.pairCounts(db, batch, pair), rule = A.applyCellRule(counts, params, { mask });
  const un = Z.rankUnexpected([{ pair, rule }], { min_residual: o.min_residual === undefined ? 3 : o.min_residual, q_max: params.q_max, max_items: 1 });
  const rare = Z.rareCombinations([{ pair, counts }], { min_exposed: params.min_exposed, rare_ratio: o.rare_ratio === undefined ? 0.25 : o.rare_ratio, min_expected: o.min_expected === undefined ? 5 : o.min_expected, max_items: 1 });
  const listed = { unexpected: un.kept > 0, rare: rare.listed > 0 };
  const base = un.items[0] || rare.items[0] || { pair, cells: { a: counts.both, b: counts.a_only, c: counts.b_only, d: counts.neither } };
  const m = Z.applyAnomalyCellRule(base, { min_cell: params.min_cell }, { mask }), effect = {};
  if (listed.unexpected || listed.rare) for (const k of Object.keys(m)) if (!LEAVE_OUT.includes(k)) effect[k] = m[k];
  return { kind: 'anomaly', stat_status: listed.unexpected || listed.rare ? 'needs_investigation' : 'not_listed', reasons: [], listed, tests: 1, stats: { counts: m.table, effect, q: listed.unexpected || listed.rare ? (m.q === undefined ? null : m.q) : null } };
}
async function recomputeTemporal(db, batch, def, o, mask) {
  const T = require('./miner-temporal');
  if (typeof o.unit !== 'string' || o.unit.trim() === '') bad('opts.unit is needed: the unit of the lab (a definition holds none)');
  const params = { window_days: def.pre_days, unit: o.unit }, summary = await T.temporal(db, batch, def.anchor, def.measure, params);
  const rule = T.applyTemporalCellRule(summary, { min_pairs: o.min_pairs === undefined ? 20 : o.min_pairs }, { mask });
  return { kind: 'temporal', stat_status: rule.ok ? 'needs_investigation' : 'insufficient_data', reasons: rule.reasons, tests: 1,
    stats: { counts: rule.table, effect: { n_tested: rule.n_tested, ties_left_out: rule.ties_left_out, median_change: rule.median_change, q1: rule.q1, q3: rule.q3, p: rule.p, p_method: rule.p_method, direction: rule.direction }, q: rule.p },
    time_summary: { window_days: def.pre_days, unit: o.unit } };
}

async function recompute(db, batch, definition, opts) {
  const o = opts === undefined ? {} : opts;
  if (!isObj(o)) bad('opts must be an object');
  for (const k of Object.keys(o)) if (!['mask', 'direction_min', 'min_residual', 'rare_ratio', 'min_expected', 'unit', 'min_pairs'].includes(k)) bad(`${k} is not an option`);
  if (o.min_residual !== undefined && !(real(o.min_residual) && o.min_residual >= 0)) bad('opts.min_residual must be a number, 0 or more');   // checked before any query runs
  if (o.rare_ratio !== undefined && !(real(o.rare_ratio) && o.rare_ratio >= 0 && o.rare_ratio <= 1)) bad('opts.rare_ratio must be a number from 0 to 1');
  if (o.min_expected !== undefined && !(real(o.min_expected) && o.min_expected > 0)) bad('opts.min_expected must be a number above 0');
  if (o.min_pairs !== undefined && !(Number.isInteger(o.min_pairs) && o.min_pairs >= 1)) bad('opts.min_pairs must be a whole number, 1 or more');
  if (o.direction_min !== undefined && !(real(o.direction_min) && o.direction_min > 0.5 && o.direction_min <= 1)) bad('opts.direction_min must be above 0.5 and at most 1');
  if (!db || typeof db.query !== 'function') bad('db must have query(text, values)');
  const v = require('./pattern-def').validate(definition);
  if (!v.ok) bad(`invalid definition: ${v.errors.join('; ')}`);
  const def = v.definition, mask = o.mask !== false;
  if (def.kind === 'anomaly' && def.mode !== 'pair') bad('A patient-mode anomaly (outliers) cannot be recomputed.', 'no_recompute');
  checkRecomputable(def);
  const A = require('./miner-assoc'), params = { ...def.parameters };
  if (def.kind === 'anomaly') return recomputeAnomaly(db, batch, def, params, o, mask, A);
  if (def.kind === 'temporal') return recomputeTemporal(db, batch, def, o, mask);
  if (def.kind === 'association') {
    const pair = { a: def.a, b: def.b }, counts = await A.pairCounts(db, batch, pair), rule = A.applyCellRule(counts, params, { mask });
    const item = A.adjustRun([{ pair, counts, rule, stats: rule.ok ? A.assocStats(rule) : null }]).items[0], st = A.assignStatus(item, params);
    return { kind: 'association', stat_status: st.status, reasons: st.reasons, tests: 1, stats: { counts: rule.table, effect: effectOf(item.stats), q: item.q } };
  }
  const S = require('./miner-seq'), direction_min = o.direction_min === undefined ? DEFAULT_DIRECTION_MIN : o.direction_min;
  const window_days = require('./cascade-time').windowOf(def.window);
  const sp = { ...params, direction_min, window_days }, pair = { a: def.steps[0], b: def.steps[1] };
  const counts = await S.seqCounts(db, batch, pair, { window_days }), rule = S.applyOrderCellRule(counts, sp, { mask });
  const item = A.adjustRun([{ pair, counts, rule, stats: rule.ok ? S.seqStats(rule) : null }]).items[0], st = S.seqStatus(item, sp);
  const hidden = mask && rule.both_present === null;   // a count under 5: the shares, the ratio, p and q are not shown (as in a discovery run)
  const effect = item.stats && hidden ? { ...effectOf(item.stats), direction_share: null, ratio: null, p: null, direction: null } : effectOf(item.stats);
  return { kind: 'sequence', stat_status: st.status, reasons: st.reasons, tests: 1, stats: { counts: rule.table, effect, q: hidden ? null : item.q },
    time_summary: { unusable_share: rule.unusable_share, window_days } };
}

async function revalidateVersion(db, pattern, previousEvidence, batch, opts) {
  const o = opts === undefined ? {} : opts;
  if (!isObj(o)) bad('opts must be an object');
  if (!isObj(pattern) || !isObj(pattern.definition)) bad('pattern must be an object with a definition');
  if (!isObj(previousEvidence)) bad('previousEvidence must be an evidence object');
  if (o.mask !== undefined) bad('mask cannot be set in a revalidation: small counts are always hidden');
  const { rel_tolerance, ...recomputeOpts } = o, classifyOpts = rel_tolerance === undefined ? undefined : { rel_tolerance };
  readOpts(classifyOpts);   // a bad tolerance is refused before the batch is scanned
  const evidence = await recompute(db, batch, pattern.definition, recomputeOpts);
  const c = classify(previousEvidence, evidence, classifyOpts);
  return { evidence, classification: c.classification, reasons: c.reasons, delta: c.delta };
}

module.exports = { CLASSES, DEFAULT_REL_TOLERANCE, DEFAULT_DIRECTION_MIN, classify, strengthOf, directionOf, recompute, revalidateVersion };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const ev = (status, lift, q = 0.01, counts = { both: 20 }) => ({ stat_status: status, stats: { counts, effect: { lift }, q } });
  assert.strictEqual(classify(ev('supported', 3), ev('supported', 3.1)).classification, 'remains_supported');
  assert.strictEqual(classify(ev('supported', 3), ev('unsupported', 1)).classification, 'unsupported');
  assert.strictEqual(classify(ev('supported', 3), ev('insufficient_data', undefined)).classification, 'insufficient_data');
  assert.throws(() => classify(null, ev('supported', 3)), (e) => e.code === 'invalid');
  revalidateVersion({ query: async () => ({ rows: [] }) }, null, ev('supported', 3), 'demo').then(() => assert.fail('refused'), (e) => { assert.strictEqual(e.code, 'invalid'); console.log('revalidate self-test ok'); });
}
