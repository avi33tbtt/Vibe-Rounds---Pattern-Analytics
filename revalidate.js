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
//   Later rows add the anomaly and temporal kinds (G1c) and revalidateVersion (G1d). Nothing here writes anything or calls a model.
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
  const els = def.kind === 'association' ? [def.a, def.b] : def.steps;
  for (const e of els) { if (e.value_rule !== undefined) no('A value rule cannot be recomputed yet.'); if (e.min_episodes !== undefined) no('An episode count cannot be recomputed yet.'); }
  if (def.kind === 'association' && def.window !== undefined) no('An association window cannot be recomputed yet.');
  if (def.kind === 'sequence') {
    if (def.steps.length !== 2) no('Only a sequence of two steps can be recomputed yet.');
    if (def.max_gap_days !== undefined) no('A longest gap between steps cannot be recomputed yet.');
  }
}
// The masked effect: the statistics without the raw cells (the counts already carry the masked table).
const effectOf = (stats) => { if (!isObj(stats)) return {}; const { cells, ...rest } = stats; return rest; };

async function recompute(db, batch, definition, opts) {
  const o = opts === undefined ? {} : opts;
  if (!isObj(o)) bad('opts must be an object');
  for (const k of Object.keys(o)) if (!['mask', 'direction_min'].includes(k)) bad(`${k} is not an option`);
  if (!db || typeof db.query !== 'function') bad('db must have query(text, values)');
  const v = require('./pattern-def').validate(definition);
  if (!v.ok) bad(`invalid definition: ${v.errors.join('; ')}`);
  const def = v.definition, mask = o.mask !== false;
  if (def.kind !== 'association' && def.kind !== 'sequence') bad(`A ${def.kind} definition cannot be recomputed yet.`, 'no_recompute');
  checkRecomputable(def);
  const A = require('./miner-assoc'), params = { ...def.parameters };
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

module.exports = { CLASSES, DEFAULT_REL_TOLERANCE, DEFAULT_DIRECTION_MIN, classify, strengthOf, directionOf, recompute };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const ev = (status, lift, q = 0.01, counts = { both: 20 }) => ({ stat_status: status, stats: { counts, effect: { lift }, q } });
  assert.strictEqual(classify(ev('supported', 3), ev('supported', 3.1)).classification, 'remains_supported');
  assert.strictEqual(classify(ev('supported', 3), ev('unsupported', 1)).classification, 'unsupported');
  assert.strictEqual(classify(ev('supported', 3), ev('insufficient_data', undefined)).classification, 'insufficient_data');
  assert.throws(() => classify(null, ev('supported', 3)), (e) => e.code === 'invalid');
  console.log('revalidate self-test ok');
}
