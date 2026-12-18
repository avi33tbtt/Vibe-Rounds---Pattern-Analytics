// VibeRounds Pattern Analytics: the AI review gate (row E2b, plan §9, PD-13). Pure, in memory, no model call, no SQL, no patient data.
// Three checks stand between a pattern and an AI review call:
// 1. the master switch LLM_PATTERN_REVIEW_ENABLED (default off; only the word "true" turns it on; read at call time);
// 2. per-session acceptance of the disclaimer PDISC-1 (drafted by Claude, needs legal or ethics review before any use beyond synthetic data). The acceptance is sent with ai-preview, so there is no route of its own;
// 3. a stored preview hash: the sha256 of the exact request the person previewed, bound to the session, pattern, version and evidence run, with a short expiry and a size cap. The result step takes the hash once (single use).
// A session key is any stable string for one sign-in (the caller passes e.g. the session token hash, never the raw token). Errors carry e.code: disabled | consent | too_large | no_preview | invalid.
// Self-test: node ai-review-gate.js --selftest
'use strict';

const crypto = require('crypto');

const DISCLAIMER_VERSION = 'PDISC-1';
const DISCLAIMER_TEXT = 'AI review sees aggregate pattern data only (the pattern definition, counts, effect sizes and data quality), never patient-level rows. Its output is advisory. It may be wrong, may recall literature inaccurately, and verifies nothing. It cannot approve a pattern: only a named human reviewer can.';
const TTL_MS = 10 * 60 * 1000;
const MAX_REQUEST_BYTES = 200 * 1024;
const MAX_PER_SESSION = 20;
const MAX_TOTAL = 500;

const fail = (code, msg) => { const e = new Error(msg); e.code = code; throw e; };
const isKey = (x) => typeof x === 'string' && x !== '' && x.length <= 200;

const switchOn = (env = process.env) => String(env.LLM_PATTERN_REVIEW_ENABLED || '').trim().toLowerCase() === 'true';

// Stable text of a JSON value: object keys sorted, so the same request always gives the same hash.
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}
const hashRequest = (request) => crypto.createHash('sha256').update(canonical(request)).digest('hex');

function bindingOf(b) {
  if (!b || typeof b !== 'object' || typeof b.pattern_id !== 'string' || !/^PAT-\d{6,}$/.test(b.pattern_id) || !Number.isSafeInteger(b.version) || b.version < 1 || !/^[1-9]\d{0,17}$/.test(String(b.evidence_id))) {
    fail('invalid', 'a preview is bound to a pattern id, a version and an evidence run id');
  }
  return { pattern_id: b.pattern_id, version: b.version, evidence_id: String(b.evidence_id) };
}

// opts: { env, now (ms clock), ttlMs, maxRequestBytes, maxPerSession, maxTotal } (tests pass small values)
function createGate(opts = {}) {
  const env = opts.env || process.env, now = opts.now || Date.now;
  const ttl = opts.ttlMs || TTL_MS, maxBytes = opts.maxRequestBytes || MAX_REQUEST_BYTES, perSession = opts.maxPerSession || MAX_PER_SESSION, maxTotal = opts.maxTotal || MAX_TOTAL;
  const accepted = new Map();   // sessionKey -> version accepted
  const previews = new Map();   // sessionKey + '\n' + hash -> { binding, expires }

  function sweep() { const t = now(); for (const [k, v] of previews) if (v.expires <= t) previews.delete(k); }

  const gate = {
    enabled: () => switchOn(env),

    // Step 1 and 2 together, for ai-preview: the switch, then acceptance. acceptedVersion is what the browser sent; it counts only if it is exactly the current disclaimer version.
    requireAccess(sessionKey, acceptedVersion) {
      if (!switchOn(env)) fail('disabled', 'AI review is switched off (LLM_PATTERN_REVIEW_ENABLED is not true)');
      if (!isKey(sessionKey)) fail('invalid', 'a session is needed');
      if (acceptedVersion === DISCLAIMER_VERSION) accepted.set(sessionKey, DISCLAIMER_VERSION);
      if (accepted.get(sessionKey) !== DISCLAIMER_VERSION) fail('consent', `the AI review disclaimer ${DISCLAIMER_VERSION} must be accepted first`);
      return { disclaimer_version: DISCLAIMER_VERSION };
    },

    // Step 3 (store): keeps the hash of the exact request that was previewed. Returns the hash. Needs access first.
    storePreview(sessionKey, binding, request) {
      gate.requireAccess(sessionKey);
      const b = bindingOf(binding);
      const text = canonical(request);
      if (Buffer.byteLength(text) > maxBytes) fail('too_large', `the request is larger than ${maxBytes} bytes`);
      sweep();
      const mine = [...previews.keys()].filter((k) => k.startsWith(`${sessionKey}\n`));
      if (mine.length >= perSession) previews.delete(mine[0]);                    // the oldest of this session goes first
      while (previews.size >= maxTotal) previews.delete(previews.keys().next().value);
      const hash = hashRequest(request);
      previews.set(`${sessionKey}\n${hash}`, { binding: b, expires: now() + ttl });
      return hash;
    },

    // Step 3 (use): the result step. The hash must be stored by THIS session for the same pattern, version and run, and not expired. Single use: it is removed.
    takePreview(sessionKey, hash, binding) {
      if (!switchOn(env)) fail('disabled', 'AI review is switched off (LLM_PATTERN_REVIEW_ENABLED is not true)');
      if (!isKey(sessionKey)) fail('invalid', 'a session is needed');
      const b = bindingOf(binding);
      sweep();
      const key = `${sessionKey}\n${typeof hash === 'string' ? hash : ''}`;
      const e = typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash) ? previews.get(key) : undefined;
      if (!e || e.binding.pattern_id !== b.pattern_id || e.binding.version !== b.version || e.binding.evidence_id !== b.evidence_id) fail('no_preview', 'no matching preview: preview the request again');
      previews.delete(key);
      return { preview_hash: hash, ...e.binding };
    },

    forget(sessionKey) { accepted.delete(sessionKey); for (const k of [...previews.keys()]) if (k.startsWith(`${sessionKey}\n`)) previews.delete(k); },   // sign-out
    size: () => previews.size
  };
  return gate;
}

module.exports = { DISCLAIMER_VERSION, DISCLAIMER_TEXT, TTL_MS, MAX_REQUEST_BYTES, switchOn, canonical, hashRequest, createGate };

if (require.main === module && process.argv.includes('--selftest')) {
  (() => {
    const assert = require('assert');
    const code = (f) => { try { f(); } catch (e) { return e.code; } return 'none'; };
    assert.strictEqual(switchOn({}), false); assert.strictEqual(switchOn({ LLM_PATTERN_REVIEW_ENABLED: 'false' }), false); assert.strictEqual(switchOn({ LLM_PATTERN_REVIEW_ENABLED: ' TRUE ' }), true); assert.strictEqual(switchOn({ LLM_PATTERN_REVIEW_ENABLED: '1' }), false);
    assert.strictEqual(hashRequest({ a: 1, b: [2, { c: 3, d: 4 }] }), hashRequest({ b: [2, { d: 4, c: 3 }], a: 1 }));   // key order does not matter
    assert.notStrictEqual(hashRequest({ a: 1 }), hashRequest({ a: 2 })); assert.match(hashRequest({}), /^[0-9a-f]{64}$/);
    assert.ok(DISCLAIMER_VERSION === 'PDISC-1' && /cannot approve/.test(DISCLAIMER_TEXT));
    const env = { LLM_PATTERN_REVIEW_ENABLED: 'true' }; let t = 1000;
    const g = createGate({ env, now: () => t, ttlMs: 100, maxRequestBytes: 100, maxPerSession: 2 });
    const B = { pattern_id: 'PAT-000001', version: 2, evidence_id: '9' }, R = { x: 1 };
    assert.strictEqual(code(() => createGate({ env: {} }).requireAccess('s', 'PDISC-1')), 'disabled');          // switch off beats acceptance
    assert.strictEqual(code(() => g.requireAccess('s')), 'consent'); assert.strictEqual(code(() => g.requireAccess('s', 'PDISC-0')), 'consent'); assert.strictEqual(code(() => g.requireAccess('s', true)), 'consent');
    assert.strictEqual(code(() => g.storePreview('s', B, R)), 'consent');                                        // no preview without acceptance
    assert.strictEqual(g.requireAccess('s', 'PDISC-1').disclaimer_version, 'PDISC-1'); assert.strictEqual(code(() => g.requireAccess('s')), 'none');   // stays accepted in this session
    assert.strictEqual(code(() => g.requireAccess('other')), 'consent');                                         // not in another session
    assert.strictEqual(code(() => g.requireAccess('', 'PDISC-1')), 'invalid');
    const h = g.storePreview('s', B, R); assert.strictEqual(h, hashRequest(R));
    assert.strictEqual(code(() => g.takePreview('other', h, B)), 'no_preview');                                  // another session
    for (const bad of [{ ...B, pattern_id: 'PAT-000002' }, { ...B, version: 3 }, { ...B, evidence_id: '10' }]) assert.strictEqual(code(() => g.takePreview('s', h, bad)), 'no_preview', JSON.stringify(bad));
    assert.strictEqual(code(() => g.takePreview('s', 'f'.repeat(64), B)), 'no_preview'); assert.strictEqual(code(() => g.takePreview('s', 'nothex', B)), 'no_preview'); assert.strictEqual(code(() => g.takePreview('s', h, { pattern_id: 'x' })), 'invalid');
    assert.deepStrictEqual(g.takePreview('s', h, { ...B, evidence_id: 9 }), { preview_hash: h, ...B });          // number run id accepted
    assert.strictEqual(code(() => g.takePreview('s', h, B)), 'no_preview');                                      // single use
    const h2 = g.storePreview('s', B, R); t += 101; assert.strictEqual(code(() => g.takePreview('s', h2, B)), 'no_preview');   // expired
    assert.strictEqual(code(() => g.storePreview('s', B, { big: 'x'.repeat(200) })), 'too_large'); assert.strictEqual(code(() => g.storePreview('s', { pattern_id: 'PAT-000001' }, R)), 'invalid');
    const a = g.storePreview('s', B, { n: 1 }), b2 = g.storePreview('s', B, { n: 2 }), c = g.storePreview('s', B, { n: 3 });   // per-session cap 2: the oldest goes
    assert.strictEqual(code(() => g.takePreview('s', a, B)), 'no_preview'); assert.strictEqual(code(() => g.takePreview('s', b2, B)), 'none'); assert.strictEqual(code(() => g.takePreview('s', c, B)), 'none');
    const d = g.storePreview('s', B, { n: 4 }); g.forget('s'); assert.strictEqual(g.size(), 0); assert.strictEqual(code(() => g.takePreview('s', d, B)), 'no_preview'); assert.strictEqual(code(() => g.requireAccess('s')), 'consent');   // sign-out forgets
    const off = { LLM_PATTERN_REVIEW_ENABLED: 'true' }, g2 = createGate({ env: off, now: () => t }); g2.requireAccess('s', 'PDISC-1'); const h3 = g2.storePreview('s', B, R);
    off.LLM_PATTERN_REVIEW_ENABLED = 'false'; assert.strictEqual(code(() => g2.takePreview('s', h3, B)), 'disabled'); assert.strictEqual(g2.enabled(), false);   // switching off mid-way stops the result step too
    console.log('ai-review-gate.js selftest: ok');
  })();
}
