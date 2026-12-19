// Row E3a tests: AI settings on the Review tab (endpoint, model, key kept in page memory only). Run: node --test test/ai-settings-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));
const a = html.indexOf('(function () {\n  // Row E3a');
const script = html.slice(a, html.indexOf('\n})();', a) + 6);

test('the section is apart from the forms, says where the values live, and the key is a password field', () => {
  for (const id of ['ai-set', 'ai-set-h', 'ai-endpoint', 'ai-model', 'ai-key', 'ai-set-status']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /<input type="password" id="ai-key" autocomplete="off"/);
  assert.match(panel, /never sent to this server/);
  for (const id of ['ai-save', 'ai-test', 'ai-forget', 'ai-act-status', 'ai-act-error']) assert.ok(panel.includes(`id="${id}"`), id);
  const sec = panel.slice(panel.indexOf('id="ai-set"'), panel.indexOf('<form id="rv-form"'));
  assert.ok(!sec.includes('<form') && !sec.includes('rv-decision'), 'no form in the AI settings');
  assert.ok(panel.indexOf('id="ai-set"') > panel.indexOf('id="rv-ai"') && panel.indexOf('id="ai-set"') < panel.indexOf('<form id="rv-form"'));
  assert.match(panel, /id="ai-set-status" role="status" aria-live="polite"/);
});

test('the script never touches browser storage, cookies, the network or innerHTML', () => {
  assert.ok(a > 0 && script.length > 200);
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|XMLHttpRequest|innerHTML|insertAdjacentHTML/.test(script));
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

function load() {
  const els = {}, handlers = {};
  const el = (id) => (els[id] = els[id] || { value: '', textContent: '', addEventListener: (ev, f) => { (handlers[id] = handlers[id] || []).push([ev, f]); } });
  const window = {};
  new Function('document', 'window', script)({ getElementById: el }, window);
  const type = (id, v) => { el(id).value = v; (handlers[id] || []).forEach(([ev, f]) => ev === 'input' && f()); };
  return { S: window.AiSettings, els, type };
}
const GOOD = { endpoint: 'https://api.example.org/v1/chat/completions', model: 'model-x', key: 'sk-abc123' };

test('a good set of settings is ok and trimmed; the status line follows what is typed', () => {
  const { S, els, type } = load();
  assert.strictEqual(els['ai-set-status'].textContent, 'Not set yet.');
  assert.deepStrictEqual(S.get().problems.length, 3);
  type('ai-endpoint', ` ${GOOD.endpoint} `); assert.match(els['ai-set-status'].textContent, /model name/);
  type('ai-model', ' model-x '); assert.match(els['ai-set-status'].textContent, /API key/);
  type('ai-key', ' sk-abc123 ');
  assert.deepStrictEqual(S.get(), { ...GOOD, ok: true, problems: [] });
  assert.match(els['ai-set-status'].textContent, /^Ready/);
  S.clear(); assert.strictEqual(els['ai-key'].value, ''); assert.strictEqual(S.get().ok, false);
});

test('endpoint rules: https only (http for localhost), no user name or password, no # part, a real web address', () => {
  const { S } = load();
  const bad = (endpoint, re) => { const r = S.check({ ...GOOD, endpoint }); assert.strictEqual(r.ok, false, endpoint); assert.match(r.problems[0], re, endpoint); };
  bad('', /endpoint URL/); bad('api.example.org', /web address/); bad('ftp://x.org/v1', /web address/); bad('javascript:alert(1)', /web address/);
  bad('http://api.example.org/v1', /https/); bad('https://user:pw@api.example.org/v1', /user name/); bad('https://api.example.org/v1#x', /# part/);
  for (const ok of ['https://api.example.org/v1', 'http://localhost:11434/v1/chat/completions', 'http://127.0.0.1:8080/v1', 'http://[::1]:8080/v1']) assert.strictEqual(S.check({ ...GOOD, endpoint: ok }).ok, true, ok);
});

test('model and key rules', () => {
  const { S } = load();
  assert.match(S.check({ ...GOOD, model: ' ' }).problems[0], /model name/);
  assert.match(S.check({ ...GOOD, model: 'm'.repeat(201) }).problems[0], /too long/);
  assert.match(S.check({ ...GOOD, key: '' }).problems[0], /API key/);
  assert.match(S.check({ ...GOOD, key: 'sk abc' }).problems[0], /looks wrong/);
  assert.match(S.check({ ...GOOD, key: 'sk-a\nb' }).problems[0], /looks wrong/);
  assert.strictEqual(S.check({ ...GOOD, key: 'k'.repeat(501) }).ok, false);
  assert.strictEqual(S.check({}).problems.length, 3);
});
