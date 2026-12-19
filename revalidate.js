// VibeRounds Pattern Analytics: revalidation (plan 5.4, PD-7). Prototype, not for clinical use. Associations, not causal claims (PD-9).
// Row G1a (this part): the pure classifier. classify(previous, next, opts) compares two evidence results of the same pattern version (an earlier run and a new run on another dataset version).
//   previous, next: { stat_status, stats: { counts, effect, q } }, the masked evidence as saved (extra keys are ignored).
//   Returns { classification, reasons, delta }. classification is one of CLASSES:
//     remains_supported, weaker, unsupported, stronger_or_new_evidence, insufficient_data.
//   The new run's own status decides first: insufficient_data -> insufficient_data; unsupported -> unsupported; weak -> weaker; supported is then compared with the earlier run:
//   an earlier run that was not supported becomes stronger_or_new_evidence; a flipped direction becomes unsupported; otherwise the strength of the effect decides (opts.rel_tolerance, default 0.25).
//   Strength is |ln lift| (association) or |direction_share - 0.5| * 2 (sequence). A hidden or missing number (null, "<5", text) is never compared: that comparison gives insufficient_data (reason hidden_number).
//   delta holds from/to pairs as saved (hidden stays hidden); a change is worked out only where both numbers are real.
//   Later rows add recompute (G1b, G1c) and revalidateVersion (G1d). Nothing here reads patient data, writes anything or calls a model.
// Self-test: node revalidate.js --selftest
'use strict';

const CLASSES = Object.freeze(['remains_supported', 'weaker', 'unsupported', 'stronger_or_new_evidence', 'insufficient_data']);
const STATUSES = Object.freeze(['supported', 'weak', 'unsupported', 'insufficient_data']);
const DEFAULT_REL_TOLERANCE = 0.25;
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const real = (x) => typeof x === 'number' && Number.isFinite(x);
function bad(msg) { const e = new Error(msg); e.code = 'invalid'; throw e; }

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

module.exports = { CLASSES, DEFAULT_REL_TOLERANCE, classify, strengthOf, directionOf };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const ev = (status, lift, q = 0.01, counts = { both: 20 }) => ({ stat_status: status, stats: { counts, effect: { lift }, q } });
  assert.strictEqual(classify(ev('supported', 3), ev('supported', 3.1)).classification, 'remains_supported');
  assert.strictEqual(classify(ev('supported', 3), ev('unsupported', 1)).classification, 'unsupported');
  assert.strictEqual(classify(ev('supported', 3), ev('insufficient_data', undefined)).classification, 'insufficient_data');
  assert.throws(() => classify(null, ev('supported', 3)), (e) => e.code === 'invalid');
  console.log('revalidate self-test ok');
}
