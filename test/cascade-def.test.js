// Row N1 tests: Test Your Cascade hypothesis definition. Run: node --test test/cascade-def.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const D = require('../cascade-def');
const P = require('../pattern-def');
const S = 'http://snomed.info/sct', el = (code, more) => ({ system: S, code, ...more });
const flag = { scope: { require: [el('44054006')] }, steps: [el('38341003', { min_episodes: 2 }), el('709044004')], window: 730, max_gap_days: 540 };
const LAB = { '44054006': 'diabetes', '38341003': 'hypertension', '709044004': 'CKD' };

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cascade-def.js'), '--selftest']).toString(), /selftest: ok/);
});

test('flagship hypothesis hash equals SHA-256 of its canonical text, computed independently (Python hashlib)', () => {
  assert.strictEqual(D.hypothesisHash(flag), 'ea5c2b58c0ea7f0497ec82fee08949dfb92352770e66c620dae90138b65b5664');
});

test('hypotheses are sequence definitions; the cohort requirement is part of the hash', () => {
  assert.strictEqual(D.validateHypothesis(flag).definition.kind, 'sequence');
  assert.ok(D.hypothesisHash(flag) !== D.hypothesisHash({ ...flag, scope: {} }));
  assert.ok(D.hypothesisHash(flag) !== D.hypothesisHash({ ...flag, scope: { require: [el('44054006')], sex: 'male' } }));
  assert.ok(!P.validate({ kind: 'sequence', ...flag, scope: { require: [] } }).ok);
  assert.ok(!P.validate({ kind: 'sequence', ...flag, scope: { require: [el('1'), el('2'), el('3'), el('4')] } }).ok);
});

test('rules: 2 to 4 distinct steps, gap not above the window, no cohort element repeated as a step', () => {
  assert.ok(!D.validateHypothesis({ ...flag, steps: [el('1')] }).ok);
  assert.ok(D.validateHypothesis({ ...flag, steps: [el('1'), el('2'), el('3'), el('4')] }).ok);
  assert.ok(!D.validateHypothesis({ ...flag, steps: [el('1'), el('2'), el('3'), el('4'), el('5')] }).ok);
  assert.match(D.validateHypothesis({ ...flag, steps: [el('1'), el('1')] }).errors.join(), /same element/);
  assert.match(D.validateHypothesis({ ...flag, max_gap_days: 731 }).errors.join(), /longer than the window/);
  assert.ok(D.validateHypothesis({ ...flag, window: 'lifetime', max_gap_days: 5000 }).ok);
  assert.match(D.validateHypothesis({ ...flag, steps: [el('44054006'), el('2')] }).errors.join(), /cohort/);
  assert.ok(!D.validateHypothesis(null).ok);
});

test('a changed definition is a new version (different hash); the same meaning is not', () => {
  assert.ok(D.sameHypothesis(flag, { ...flag, parameters: { min_exposed: 20 } }));   // explicit default
  assert.ok(!D.sameHypothesis(flag, { ...flag, window: 731 }));
  assert.ok(!D.sameHypothesis(flag, { ...flag, steps: [flag.steps[0], el('709044004', { min_episodes: 2 })] }));
});

test('alternative orders: n! orders (2, 6, 24), original first, all hashes different', () => {
  for (const [n, count] of [[2, 2], [3, 6], [4, 24]]) {
    const o = D.alternativeOrders({ ...flag, steps: Array.from({ length: n }, (_, i) => el(String(i + 1))) });
    assert.strictEqual(o.length, count); assert.strictEqual(o[0].is_original, true);
    assert.strictEqual(o.filter((x) => x.is_original).length, 1); assert.strictEqual(new Set(o.map((x) => x.hash)).size, count);
  }
  const two = D.alternativeOrders(flag);
  assert.deepStrictEqual(two[1].definition.steps.map((s) => s.code), ['709044004', '38341003']);   // reversed order keeps each step's own rules
  assert.strictEqual(two[1].definition.steps[1].min_episodes, 2);
});

test('wording says "followed by", is labelled pre-specified, never claims cause', () => {
  const t = D.describe(flag, LAB);
  assert.strictEqual(t, 'Among patients with diabetes: hypertension (at least 2 episodes), followed by CKD within 730 days, with at most 540 days between steps. pre-specified; shows order, not cause.');
  assert.strictEqual(D.LABELS.hypothesis, 'pre-specified'); assert.strictEqual(D.LABELS.mined, 'exploratory');
  assert.match(D.describe({ ...flag, scope: {}, window: 'lifetime', max_gap_days: undefined }, LAB), /^Among all patients: .* at any time\./);
});
