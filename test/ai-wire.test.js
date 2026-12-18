// Row E3d tests: the browser-side wire helper (build the model request, pull the reply out). Pure, no network. Run: node --test test/ai-wire.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const a = html.indexOf('(function () {\n  // Row E3d');
const script = html.slice(a, html.indexOf('\n})();', a) + 6);
const window = {};
new Function('window', script)(window);
const W = window.AiWire;

const PREVIEW = { request: { prompt_version: 'PAR-1', instructions: 'Reply with one JSON object.', input: { pattern: { id: 'PAT-000001', version: 2 }, evidence: { stats: { n: 42 } } } }, schema: { type: 'object', marker: 'SCHEMA-ONLY' }, preview_hash: 'c'.repeat(64), binding: { pattern_id: 'PAT-000001', version: 2, evidence_id: '4' } };
const SET = { endpoint: 'https://api.example.org/v1/chat/completions', model: 'model-x', key: 'sk-SECRET-123', ok: true, problems: [] };

test('the script is pure: no network, storage, page elements or innerHTML; it parses with the rest of the page', () => {
  assert.ok(a > 0 && script.length > 500);
  assert.ok(!/fetch\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|document\.|innerHTML|insertAdjacentHTML/.test(script));
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

test('build sends exactly what the preview showed: instructions and input, nothing else; the key is in the header only', () => {
  const r = W.build(PREVIEW, SET);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.url, SET.endpoint);
  assert.deepStrictEqual(r.headers, { 'Content-Type': 'application/json', Authorization: 'Bearer sk-SECRET-123' });
  const b = JSON.parse(r.body);
  assert.strictEqual(b.model, 'model-x');
  assert.deepStrictEqual(b.messages.map((m) => m.role), ['system', 'user']);
  assert.strictEqual(b.messages[0].content, PREVIEW.request.instructions);
  assert.deepStrictEqual(JSON.parse(b.messages[1].content), PREVIEW.request.input);
  assert.ok(!r.body.includes('sk-SECRET-123') && !r.body.includes('SCHEMA-ONLY') && !r.body.includes('c'.repeat(64)) && !r.body.includes('evidence_id'), 'no key, schema, hash or ids in the body');
  assert.deepStrictEqual(Object.keys(b).sort(), ['messages', 'model', 'response_format', 'temperature']);
});

test('build refuses with a plain reason when there is no preview or the settings are not ok', () => {
  for (const p of [null, {}, { request: null }, { request: { instructions: '', input: {} } }, { request: { instructions: 'x', input: [] } }, { request: { instructions: 5, input: {} } }]) {
    const r = W.build(p, SET); assert.strictEqual(r.ok, false); assert.match(r.problem, /Preview the request first/);
  }
  assert.match(W.build(PREVIEW, { ok: false, problems: ['Enter your API key.'] }).problem, /API key/);
  assert.match(W.build(PREVIEW, null).problem, /settings/);
  assert.match(W.build(PREVIEW, {}).problem, /settings/);
});

const answer = (message, extra) => ({ choices: [{ message, finish_reason: 'stop', ...extra }] });

test('extract returns the reply text from a chat completions answer, including content given as parts', () => {
  assert.deepStrictEqual(W.extract(answer({ role: 'assistant', content: '{"a":1}' })), { ok: true, text: '{"a":1}' });
  assert.deepStrictEqual(W.extract(answer({ content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] })), { ok: true, text: '{"a":1}' });
});

test('extract explains every failure: not JSON, an error object, no choices, refusal, empty, cut off, too long', () => {
  const bad = (x, re) => { const r = W.extract(x); assert.strictEqual(r.ok, false); assert.match(r.problem, re); assert.strictEqual(r.text, undefined); };
  bad(null, /did not answer with JSON/); bad('text', /did not answer with JSON/); bad([], /did not answer with JSON/);
  bad({ error: { message: 'Invalid API key' } }, /returned an error: Invalid API key/); bad({ error: 'boom' }, /error: boom/); bad({ error: {} }, /returned an error\./);
  bad({ error: { message: 'x'.repeat(500) } }, /error: x{200}$/);
  bad({}, /no choices/); bad({ choices: [] }, /no choices/); bad({ choices: [{}] }, /no choices/);
  bad(answer({ refusal: 'I cannot help with that.', content: null }), /declined/);
  bad(answer({ content: '  ' }), /empty/); bad(answer({ content: null }), /empty/); bad(answer({ content: [] }), /empty/);
  bad(answer({ content: '{"a":' }, { finish_reason: 'length' }), /cut off/);
  bad(answer({ content: 'x'.repeat(W.MAX_REPLY + 1) }), /longer than the 60000/);
  assert.strictEqual(W.extract(answer({ content: 'x'.repeat(W.MAX_REPLY) })).ok, true);
});

test('where gives the host for the "sending to" line, or nothing for a bad address', () => {
  assert.strictEqual(W.where(SET), 'api.example.org');
  assert.strictEqual(W.where({ endpoint: 'http://localhost:11434/v1' }), 'localhost:11434');
  assert.strictEqual(W.where({ endpoint: 'nope' }), ''); assert.strictEqual(W.where({}), '');
});
