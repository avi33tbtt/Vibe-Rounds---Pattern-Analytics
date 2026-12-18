// Row E1 tests: AI review input builder and reply checker. Run: node --test test/ai-review-schema.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const A = require('../ai-review-schema');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'ai-review-schema.js'), '--selftest']).toString(), /ai-review-schema selftest: ok/);
});

const S = 'http://snomed.info/sct';
const pattern = { id: 'PAT-000001', kind: 'association', version: 1, title: 'A with B', definition: { schema_version: 1, kind: 'association', a: { system: S, code: '44054006' }, b: { system: 'http://loinc.org', code: '4548-4' }, window: 365 } };
const evidence = { stat_status: 'ok', stats: { n_a: 40, n_b: '<5', limitations: ['Only one site.'] }, sample_refs: null };

test('the request holds the definition, codes, masked counts and the limitations, and nothing else from the evidence row', () => {
  const { input, codes } = A.buildInput(pattern, evidence, { 44054006: 'diabetes' });
  assert.deepStrictEqual(codes.sort(), ['44054006', '4548-4']);
  assert.deepStrictEqual(input.pattern.codes, [{ system: S, code: '44054006', display: 'diabetes' }, { system: 'http://loinc.org', code: '4548-4', display: null }]);
  assert.deepStrictEqual(input.evidence.stats, { n_a: 40, n_b: '<5' });   // a masked count stays masked; the limitations move to their own field
  assert.deepStrictEqual(input.limitations, ['Only one site.']);
  assert.strictEqual(input.pattern.wording, null);   // only a sequence gets the plain wording
  assert.deepStrictEqual(Object.keys(input).sort(), ['evidence', 'limitations', 'pattern', 'prompt_version']);
  assert.strictEqual(input.prompt_version, A.PROMPT_VERSION);
  assert.ok(!/sample_refs|patient/i.test(JSON.stringify(input)));
});

test('anything that looks patient-level, or is too large, is refused before it can be sent', () => {
  const bad = [{ stats: { patients: [{ patient_id: 'p1' }] } }, { stats: { MRN: '1' } }, { stats: { note: 'x'.repeat(200) } }, { stats: { rows: Array(51).fill(1) } }, { sample_refs: ['Patient/1'] }, { missingness: { email: 1 } }];
  for (const o of bad) assert.throws(() => A.buildInput(pattern, { ...evidence, ...o }), (e) => e.code === 'invalid', JSON.stringify(o));
  const big = {}; for (let i = 0; i < 30; i++) big['k' + i] = Array(50).fill(1234567890);
  assert.throws(() => A.buildInput(pattern, { ...evidence, stats: big }), /larger than/);
  assert.throws(() => A.buildInput({ ...pattern, id: '' }, evidence), /pattern needs/);
});

const good = { plausibility: 'questionable', terminology_check: { result: 'partly', notes: 'Code 4548-4 is a lab, not a diagnosis.' }, interpretation: 'A and B are seen together; association only.', possible_confounders: ['Age'], contradicting_considerations: ['One site'], literature_comparison: 'From recollection only.', suggested_followups: ['Check coding'] };

test('a code or LOINC-like number that is not in the request is refused; one that is in it is accepted', () => {
  const built = A.buildInput(pattern, evidence);
  assert.strictEqual(A.checkOutput(good, built).ok, true);
  assert.strictEqual(A.checkOutput({ ...good, interpretation: 'Also 99999999 matters.' }, built).ok, false);
  assert.strictEqual(A.checkOutput({ ...good, suggested_followups: ['Add 1234-5'] }, built).ok, false);
  assert.strictEqual(A.checkOutput({ ...good, interpretation: 'Seen in 2026 and 40 patients.' }, built).ok, true);   // years and counts are not codes
});

test('causal wording is flagged but the reply is kept; negated wording is not flagged; the flags name the field', () => {
  const built = A.buildInput(pattern, evidence);
  const r = A.checkOutput({ ...good, interpretation: 'A is the cause of B, and it leads to B.', contradicting_considerations: ['This does not prove a cause.', 'Because of coding, B may be missed.'] }, built);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.flags.map((f) => `${f.field}:${f.text}`), ['interpretation:cause', 'interpretation:leads to', 'contradicting_considerations[1]:because of']);
});

test('a reply that is not the exact shape is { ok: false } with no output, and never throws', () => {
  const built = A.buildInput(pattern, evidence);
  for (const reply of [null, undefined, 5, '', '{', '{"plausibility":"plausible"}', JSON.stringify({ ...good, terminology_check: 'yes' }), { ...good, possible_confounders: [1] }, { ...good, interpretation: 'x'.repeat(1501) }]) {
    const r = A.checkOutput(reply, built);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.output, null);
    assert.ok(r.errors.length > 0);
  }
});

test('the exported rules are frozen and the instructions say advisory, aggregate, no cause', () => {
  assert.ok(Object.isFrozen(A.PLAUSIBILITY) && Object.isFrozen(A.TERMINOLOGY) && Object.isFrozen(A.KEYS) && Object.isFrozen(A.STANDARD_LIMITATIONS) && Object.isFrozen(A.OUTPUT_SCHEMA));
  assert.match(A.INSTRUCTIONS, /advisory only/);
  assert.match(A.INSTRUCTIONS, /never cause/);
  assert.match(A.INSTRUCTIONS, /not verified citations/);
  assert.deepStrictEqual(A.OUTPUT_SCHEMA.required, A.KEYS);
});
