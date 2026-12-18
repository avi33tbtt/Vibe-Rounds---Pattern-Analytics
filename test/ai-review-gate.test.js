// Row E2b tests: the AI review gate (switch, PDISC-1 acceptance, preview hash store). Pure; no database, no model.
// Run: node --test test/ai-review-gate.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createGate, hashRequest, canonical, switchOn, DISCLAIMER_VERSION, DISCLAIMER_TEXT } = require('../ai-review-gate');

const ON = () => ({ LLM_PATTERN_REVIEW_ENABLED: 'true' });
const B = { pattern_id: 'PAT-000001', version: 1, evidence_id: '4' };
const codeOf = (f) => { try { f(); } catch (e) { return e.code; } return 'none'; };

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'ai-review-gate.js'), '--selftest']).toString(), /selftest: ok/);
});

test('the switch is off by default and only the word true turns it on', () => {
  assert.strictEqual(switchOn({}), false);
  for (const v of ['', '0', '1', 'yes', 'false', 'on']) assert.strictEqual(switchOn({ LLM_PATTERN_REVIEW_ENABLED: v }), false, v);
  assert.strictEqual(switchOn({ LLM_PATTERN_REVIEW_ENABLED: 'true' }), true);
});

test('with the switch off nothing works, even with acceptance sent', () => {
  const g = createGate({ env: {} });
  assert.strictEqual(codeOf(() => g.requireAccess('s', DISCLAIMER_VERSION)), 'disabled');
  assert.strictEqual(codeOf(() => g.storePreview('s', B, { a: 1 })), 'disabled');
  assert.strictEqual(codeOf(() => g.takePreview('s', 'a'.repeat(64), B)), 'disabled');
});

test('acceptance is per session and only the exact disclaimer version counts', () => {
  const g = createGate({ env: ON() });
  for (const v of [undefined, null, '', 'PDISC-0', 'pdisc-1', true, 1]) assert.strictEqual(codeOf(() => g.requireAccess('s', v)), 'consent', String(v));
  assert.strictEqual(codeOf(() => g.requireAccess('s', DISCLAIMER_VERSION)), 'none');
  assert.strictEqual(codeOf(() => g.requireAccess('s')), 'none');
  assert.strictEqual(codeOf(() => g.requireAccess('t')), 'consent');
  assert.ok(/never patient-level/.test(DISCLAIMER_TEXT) && /cannot approve/.test(DISCLAIMER_TEXT));
});

test('the hash does not depend on key order and changes when the request changes', () => {
  assert.strictEqual(hashRequest({ a: 1, b: { c: 2, d: [3, 4] } }), hashRequest({ b: { d: [3, 4], c: 2 }, a: 1 }));
  assert.notStrictEqual(hashRequest({ a: [1, 2] }), hashRequest({ a: [2, 1] }));
  assert.strictEqual(canonical({ b: undefined, a: 1 }), '{"a":1}');
});

test('a preview is bound to session, pattern, version and run, is single use and expires', () => {
  let t = 0;
  const g = createGate({ env: ON(), now: () => t, ttlMs: 50 });
  g.requireAccess('s', DISCLAIMER_VERSION); g.requireAccess('u', DISCLAIMER_VERSION);
  const h = g.storePreview('s', B, { a: 1 });
  assert.strictEqual(h, hashRequest({ a: 1 }));
  assert.strictEqual(codeOf(() => g.takePreview('u', h, B)), 'no_preview');
  for (const bad of [{ ...B, pattern_id: 'PAT-000002' }, { ...B, version: 2 }, { ...B, evidence_id: '5' }]) assert.strictEqual(codeOf(() => g.takePreview('s', h, bad)), 'no_preview');
  assert.deepStrictEqual(g.takePreview('s', h, B), { preview_hash: h, ...B });
  assert.strictEqual(codeOf(() => g.takePreview('s', h, B)), 'no_preview');
  const h2 = g.storePreview('s', B, { a: 2 }); t = 60;
  assert.strictEqual(codeOf(() => g.takePreview('s', h2, B)), 'no_preview');
  assert.strictEqual(g.size(), 0);
});

test('size cap, per-session cap and sign-out', () => {
  const g = createGate({ env: ON(), maxRequestBytes: 50, maxPerSession: 2 });
  g.requireAccess('s', DISCLAIMER_VERSION);
  assert.strictEqual(codeOf(() => g.storePreview('s', B, { big: 'x'.repeat(100) })), 'too_large');
  const a = g.storePreview('s', B, { n: 1 }); g.storePreview('s', B, { n: 2 }); g.storePreview('s', B, { n: 3 });
  assert.strictEqual(g.size(), 2);
  assert.strictEqual(codeOf(() => g.takePreview('s', a, B)), 'no_preview');
  g.forget('s');
  assert.strictEqual(g.size(), 0);
  assert.strictEqual(codeOf(() => g.requireAccess('s')), 'consent');
});
