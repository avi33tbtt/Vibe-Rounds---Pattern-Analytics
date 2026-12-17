// Row C2 tests: pattern definitions, canonical JSON and hash. Run: node --test test/pattern-def.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const P = require('../pattern-def');
const S = 'http://snomed.info/sct';
const el = (code, more) => ({ system: S, code, ...more });
const assoc = { kind: 'association', a: el('44054006'), b: { system: 'http://loinc.org', code: '4548-4' } };

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'pattern-def.js'), '--selftest']).toString(), /selftest: ok/);
});

test('hash equals SHA-256 of the canonical text, computed independently (Python hashlib)', () => {
  assert.strictEqual(P.definitionHash(assoc), 'ac7819bdaa5e99d876ba24b142813796543e0b07dcb19280754e12ec22425fc8');
});

test('canonical text: sorted keys, defaults filled, no spaces', () => {
  const v = P.validate(assoc);
  assert.ok(v.ok);
  assert.strictEqual(P.canonicalize(v.definition), '{"a":{"code":"44054006","system":"http://snomed.info/sct"},"b":{"code":"4548-4","system":"http://loinc.org"},"kind":"association","parameters":{"lift_max":0.67,"lift_min":1.5,"min_cell":5,"min_exposed":20,"min_usable_time_share":0.7,"q_max":0.05},"schema_version":1,"scope":{}}');
});

test('step order matters for a sequence, so A then B and B then A differ', () => {
  const f = (steps) => P.definitionHash({ kind: 'sequence', steps, window: 365 });
  assert.notStrictEqual(f([el('1'), el('2')]), f([el('2'), el('1')]));
});

test('each kind has its own schema; wrong shapes are refused with a reason', () => {
  assert.ok(P.validate({ kind: 'temporal', anchor: el('1'), measure: el('2'), pre_days: 90, post_days: 90 }).ok);
  assert.ok(!P.validate({ kind: 'temporal', anchor: el('1'), measure: el('2'), pre_days: 0, post_days: 90 }).ok);
  assert.ok(P.validate({ kind: 'anomaly', mode: 'patient' }).ok);
  assert.match(P.validate({ kind: 'anomaly', mode: 'x' }).errors.join(), /mode/);
  assert.match(P.validate({ kind: 'sequence', steps: [el('1'), el('2'), el('3'), el('4'), el('5')], window: 30 }).errors.join(), /2 to 4/);
  assert.match(P.validate({ kind: 'sequence', steps: [el('1'), el('2')], window: 'd31' }).errors.join(), /window/);
  assert.match(P.validate({ ...assoc, scope: { age_min: 70, age_max: 60 } }).errors.join(), /age_min/);
  assert.match(P.validate({ ...assoc, parameters: { q_max: 0 } }).errors.join(), /q_max/);
  assert.match(P.validate({ ...assoc, parameters: { surprise: 1 } }).errors.join(), /unknown field/);
  assert.throws(() => P.definitionHash({ kind: 'association' }), /invalid definition/);
});

test('a value rule needs a unit, and validation does not change the input', () => {
  const input = { ...assoc, a: el('1', { value_rule: { op: '>=', value: 6.5, unit: '%' } }) };
  const copy = JSON.stringify(input);
  assert.ok(P.validate(input).ok);
  assert.strictEqual(JSON.stringify(input), copy);
  assert.ok(!P.validate({ ...assoc, a: el('1', { value_rule: { op: '~', value: 6.5, unit: '%' } }) }).ok);
});
