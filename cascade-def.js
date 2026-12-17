// VibeRounds Pattern Analytics: Test Your Cascade hypothesis definition (row N1, plan CS4, PD-4, PD-9).
// A hypothesis is a `sequence` definition from pattern-def.js: cohort (scope.require plus age and sex), 2 to 4 ordered steps,
// window and maximum step gap. This file adds the hypothesis rules, the neutral wording and the alternative orders. Pure functions.
// - Changing anything after seeing results is a new version: sameHypothesis() compares hashes.
// - A hypothesis result is labelled "pre-specified"; mined results are "exploratory" (LABELS).
// Self-test: node cascade-def.js --selftest
'use strict';
const { validate, definitionHash, canonicalize } = require('./pattern-def');
const { windowOf } = require('./cascade-time');

const LABELS = Object.freeze({ hypothesis: 'pre-specified', mined: 'exploratory' });
const sameElement = (x, y) => canonicalize(x) === canonicalize(y);

// input: { scope?, steps, window, max_gap_days?, parameters? } -> { ok, errors, definition }. The kind is always sequence.
function validateHypothesis(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['hypothesis must be an object'], definition: null };
  const v = validate({ ...input, kind: 'sequence' });
  if (!v.ok) return v;
  const d = v.definition, errs = [];
  for (let i = 0; i < d.steps.length; i++) for (let j = i + 1; j < d.steps.length; j++) if (sameElement(d.steps[i], d.steps[j])) errs.push(`steps[${i}] and steps[${j}] are the same element (use min_episodes for "repeated")`);
  const w = windowOf(d.window);
  if (typeof w === 'number' && Number.isFinite(w) && d.max_gap_days !== undefined && d.max_gap_days > w) errs.push('max_gap_days is longer than the window');
  for (const [i, s] of d.steps.entries()) if ((d.scope.require || []).some((r) => sameElement(r, s))) errs.push(`steps[${i}] repeats a cohort requirement; the cohort already has it`);
  return errs.length ? { ok: false, errors: errs, definition: null } : v;
}

function hypothesisHash(input) {
  const v = validateHypothesis(input);
  if (!v.ok) throw new Error(`invalid hypothesis: ${v.errors.join('; ')}`);
  return definitionHash(v.definition);
}
// Editing after the results were seen is a new version, not a change of the old one.
const sameHypothesis = (a, b) => hypothesisHash(a) === hypothesisHash(b);

// Every order of the same steps, original first, each with its own hash (CS4: alternative orders side by side). 2 to 4 steps: at most 24 orders.
function alternativeOrders(input) {
  const v = validateHypothesis(input);
  if (!v.ok) throw new Error(`invalid hypothesis: ${v.errors.join('; ')}`);
  const out = [], idx = v.definition.steps.map((_, i) => i);
  const walk = (rest, acc) => { if (!rest.length) { out.push(acc); return; } rest.forEach((k, n) => walk([...rest.slice(0, n), ...rest.slice(n + 1)], [...acc, k])); };
  walk(idx, []);
  out.sort((p, q) => (p.join() === idx.join() ? -1 : q.join() === idx.join() ? 1 : p.join() < q.join() ? -1 : 1));
  return out.map((order) => { const definition = { ...v.definition, steps: order.map((k) => v.definition.steps[k]) }; return { order, definition, hash: definitionHash(definition), is_original: order.every((k, n) => k === n) }; });
}

const name = (e, labels) => `${(labels && labels[e.code]) || `${e.system.split('/').pop()} ${e.code}`}${e.min_episodes > 1 ? ` (at least ${e.min_episodes} episodes)` : ''}${e.value_rule ? ` (${e.value_rule.op} ${e.value_rule.value} ${e.value_rule.unit})` : ''}`;
// Plain wording: "followed by within N days", never a cause (PD-9). labels: optional { code: display text }.
function describe(input, labels) {
  const v = validateHypothesis(input);
  if (!v.ok) throw new Error(`invalid hypothesis: ${v.errors.join('; ')}`);
  const d = v.definition, w = windowOf(d.window);
  const when = w === Infinity ? 'at any time' : w === 'encounter' ? 'in the same encounter' : w === 0 ? 'on the same day' : `within ${w} days`;
  const who = (d.scope.require || []).length ? `Among patients with ${d.scope.require.map((e) => name(e, labels)).join(' and ')}: ` : 'Among all patients: ';
  const gap = d.max_gap_days !== undefined ? `, with at most ${d.max_gap_days} days between steps` : '';
  return `${who}${d.steps.map((e) => name(e, labels)).join(', followed by ')} ${when}${gap}. ${LABELS.hypothesis}; shows order, not cause.`;
}

module.exports = { LABELS, validateHypothesis, hypothesisHash, sameHypothesis, alternativeOrders, describe };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
  const flag = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 730, max_gap_days: 540 };
  assert.ok(validateHypothesis(flag).ok);
  assert.strictEqual(hypothesisHash(flag), hypothesisHash({ ...flag, kind: 'sequence' }));
  assert.ok(!sameHypothesis(flag, { ...flag, window: 600 }));
  assert.ok(!validateHypothesis({ ...flag, steps: [el('1'), el('1')] }).ok);
  assert.ok(!validateHypothesis({ ...flag, max_gap_days: 800 }).ok);
  assert.ok(!validateHypothesis({ ...flag, steps: [el('44054006'), el('2')] }).ok);
  assert.strictEqual(alternativeOrders({ ...flag, steps: [el('1'), el('2'), el('3')] }).length, 6);
  assert.strictEqual(alternativeOrders(flag)[0].is_original, true);
  assert.match(describe(flag, { '44054006': 'diabetes', '38341003': 'hypertension', '709044004': 'CKD' }), /diabetes: hypertension \(at least 2 episodes\), followed by CKD within 730 days, with at most 540 days between steps\. pre-specified; shows order, not cause\./);
  assert.ok(!/\bcauses?\b/.test(describe(flag).replace('not cause', '')));   // wording never claims cause (PD-9)
  console.log('cascade-def.js selftest: ok');
}
