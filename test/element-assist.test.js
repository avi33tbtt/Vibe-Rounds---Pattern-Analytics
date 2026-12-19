// Row EL-AI tests: provider presets, Claude wire format, and the Elements assistant (suggested combinations, case ids, send to cascade). No real model. Run: node --test test/element-assist.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const grab = (start) => { const a = html.indexOf(start); assert.ok(a > 0, start); return html.slice(a, html.indexOf('\n})();', a) + 6); };
const wireScript = grab('(function () {\n  // Row E3d');
const pureScript = grab('(function () {\n  // Row EL-AI-a');
const uiScript = grab('(function () {\n  // Row EL-AI-b');
const setScript = grab('(function () {\n  // Row E3a');
const panel = html.slice(html.indexOf('<!-- BEGIN:elements -->'), html.indexOf('<!-- END:elements -->'));
const review = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));

const SET = { endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'google/gemini-2.5-flash', key: 'sk-SECRET-1', ok: true, problems: [] };
const ELS = [
  { resource: 'Condition', system: 'sct', code: 'T2D', display: 'Type 2 diabetes', patients: 90 },
  { resource: 'Observation', system: 'loinc', code: 'A1C', display: 'HbA1c', patients: 80 },
  { resource: 'MedicationRequest', system: 'rx', code: 'MET', display: 'Metformin', patients: 70 },
  { resource: 'Condition', system: 'sct', code: 'CKD', display: 'Chronic kidney disease', patients: 20 },
  { resource: 'Observation', system: 'loinc', code: 'EGFR', display: 'eGFR', patients: 60 },
];

test('markup: provider list on the Review tab, assistant panel on the Elements tab, key never sent to this server', () => {
  assert.match(review, /id="ai-provider"/);
  for (const v of ['openrouter', 'gemini', 'openai', 'anthropic', 'custom']) assert.ok(review.includes(`value="${v}"`), v);
  for (const id of ['el-ai', 'el-ai-focus', 'el-ai-run', 'el-ai-cancel', 'el-ai-open', 'el-ai-status', 'el-ai-error', 'el-ai-list']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /Never sent: case ids or patient rows/);
  assert.match(panel, /<p id="el-ai-error" role="alert">/);
  assert.match(panel, /id="el-ai-status" role="status" aria-live="polite"/);
});

test('the scripts use no storage, cookie or innerHTML; the only fetch is the model address', () => {
  for (const sc of [pureScript, uiScript]) assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|insertAdjacentHTML|XMLHttpRequest/.test(sc));
  assert.ok(!/fetch\(|document\./.test(pureScript));
  assert.deepStrictEqual([...uiScript.matchAll(/fetch\(([^,]+),/g)].map((m) => m[1].trim()), ['wire.url']);
  assert.ok(!/\.key\b/.test(uiScript));
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

function loadSettings() {
  const els = {}, h = {};
  const el = (id) => (els[id] = els[id] || { value: '', textContent: '', addEventListener: (ev, f) => { (h[id] = h[id] || {})[ev] = f; } });
  const window = {};
  new Function('document', 'window', setScript)({ getElementById: el }, window);
  return { S: window.AiSettings, els, el, choose: (v) => { el('ai-provider').value = v; h['ai-provider'].change(); } };
}

test('provider presets fill the address and a model suggestion; a typed model is kept; Other changes nothing', () => {
  const { S, els, choose } = loadSettings();
  choose('openrouter');
  assert.strictEqual(els['ai-endpoint'].value, 'https://openrouter.ai/api/v1/chat/completions');
  assert.match(els['ai-model'].value, /gemini/);
  choose('anthropic');
  assert.strictEqual(els['ai-endpoint'].value, 'https://api.anthropic.com/v1/messages');
  assert.match(els['ai-model'].value, /claude/);   // it was a preset default, so it follows the provider
  els['ai-model'].value = 'my-own-model'; choose('gemini');
  assert.match(els['ai-endpoint'].value, /generativelanguage\.googleapis\.com/);
  assert.strictEqual(els['ai-model'].value, 'my-own-model');
  choose('custom'); choose('');
  assert.match(els['ai-endpoint'].value, /generativelanguage/);
  for (const k of Object.keys(S.PRESETS)) assert.strictEqual(S.check({ ...S.PRESETS[k], key: 'k' }).ok, true, k);
});

function loadWire() { const window = {}; new Function('window', wireScript)(window); return window.AiWire; }

test('chat: OpenAI-style gets a Bearer key and no JSON switch unless asked; Claude gets its own headers and body; the key is never in a body', () => {
  const W = loadWire();
  const o = W.chat('sys', 'usr', SET, { json: false }), ob = JSON.parse(o.body);
  assert.strictEqual(o.headers.Authorization, 'Bearer sk-SECRET-1');
  assert.deepStrictEqual(Object.keys(ob).sort(), ['messages', 'model', 'temperature']);
  assert.ok(JSON.parse(W.chat('s', 'u', SET, { json: true }).body).response_format);
  const c = W.chat('sys', 'usr', { ...SET, endpoint: 'https://api.anthropic.com/v1/messages', model: 'claude-x' }, {}), cb = JSON.parse(c.body);
  assert.strictEqual(c.headers['x-api-key'], 'sk-SECRET-1'); assert.ok(!c.headers.Authorization);
  assert.strictEqual(c.headers['anthropic-version'], '2023-06-01'); assert.strictEqual(c.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.strictEqual(cb.system, 'sys'); assert.deepStrictEqual(cb.messages, [{ role: 'user', content: 'usr' }]); assert.ok(cb.max_tokens > 0);
  assert.ok(!o.body.includes('sk-SECRET-1') && !c.body.includes('sk-SECRET-1'));
  assert.match(W.chat('s', 'u', { ok: false, problems: ['Enter your API key.'] }, {}).problem, /API key/);
});

test('extract reads a Claude answer, its cut-off and its empty reply', () => {
  const W = loadWire();
  assert.deepStrictEqual(W.extract({ type: 'message', content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }], stop_reason: 'end_turn' }), { ok: true, text: '{"a":1}' });
  assert.match(W.extract({ type: 'message', content: [{ type: 'text', text: 'x' }], stop_reason: 'max_tokens' }).problem, /cut off/);
  assert.match(W.extract({ type: 'message', content: [], stop_reason: 'end_turn' }).problem, /empty/);
  assert.match(W.extract({ type: 'error', error: { message: 'bad key' } }).problem, /bad key/);
});

function loadPure() { const window = { AiWire: loadWire() }; new Function('window', pureScript)(window); return window.ElementAssist; }

test('build sends numbered elements (most patients first, at most 150), the focus, no system URLs or case ids', () => {
  const A = loadPure();
  const w = A.build(ELS, ' diabetes ', SET);
  assert.strictEqual(w.ok, true);
  const msgs = JSON.parse(w.body).messages, user = JSON.parse(msgs[1].content);
  assert.strictEqual(user.focus, 'diabetes');
  assert.deepStrictEqual(user.elements.map((e) => e.code), ['T2D', 'A1C', 'MET', 'EGFR', 'CKD']);
  assert.deepStrictEqual(user.elements.map((e) => e.id), [1, 2, 3, 4, 5]);
  assert.ok(!msgs[1].content.includes('loinc') && !w.body.includes('sk-SECRET-1'));
  assert.match(msgs[0].content, /Use ONLY ids from the list/);
  const many = Array.from({ length: 400 }, (_, i) => ({ resource: 'Condition', system: 's', code: 'C' + i, display: 'd', patients: i }));
  assert.strictEqual(A.build(many, '', SET).sent.length, 150);
  assert.match(A.build([ELS[0]], '', SET).problem, /too few/);
  assert.match(A.build(ELS, '', { ok: false, problems: ['Enter the model name.'] }).problem, /model name/);
});

test('parse keeps only valid 2 to 4 element combinations from the list, in the given order, and counts what it dropped', () => {
  const A = loadPure(), sent = A.build(ELS, '', SET).sent;   // ids: 1 T2D, 2 A1C, 3 MET, 4 EGFR, 5 CKD
  const reply = '```json\n' + JSON.stringify({ combinations: [
    { title: 'Diabetes care', why: 'Diagnosis, monitoring test, drug.', ids: [1, 2, 3] },
    { title: 'Invented', why: 'x', ids: [1, 99] },            // one real id only: dropped
    { title: 'Too many', why: 'x', ids: [1, 2, 3, 4, 5] },     // five: dropped
    { title: 'Repeat', why: 'x', ids: [3, 2, 1] },             // same set as the first: dropped
    { title: 'Same id twice', why: 'x', ids: [4, 4] },         // one distinct: dropped
    { title: 'Kidney', why: 'Function and disease.', ids: [4, '5'] },   // '5' is not a number: one id only, dropped
    { title: 'CKD and eGFR', why: 'Kidney function.', ids: [5, 4] },
  ] }) + '\n```';
  const r = A.parse(reply, sent);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.combos.map((c) => c.title), ['Diabetes care', 'CKD and eGFR']);
  assert.deepStrictEqual(r.combos[0].els.map((e) => e.code), ['T2D', 'A1C', 'MET']);
  assert.deepStrictEqual(r.combos[1].els.map((e) => e.code), ['CKD', 'EGFR']);
  assert.strictEqual(r.dropped, 5);
  assert.strictEqual(r.combos[0].els[0], sent[0]);   // the real element rows, not copies from the model
});

test('parse: text around the JSON is fine; anything else fails with a plain reason; long titles are clipped', () => {
  const A = loadPure(), sent = A.build(ELS, '', SET).sent;
  const ok = A.parse('Here you go: {"combinations":[{"title":"' + 'x'.repeat(300) + '","why":"y","ids":[1,2]}]} Hope it helps.', sent);
  assert.strictEqual(ok.ok, true); assert.strictEqual(ok.combos[0].title.length, 80);
  for (const bad of ['', 'not json', '{"combinations":"x"}', '[]', '{"combinations":[]}', '{"combinations":[{"ids":[1]}]}']) {
    const r = A.parse(bad, sent); assert.strictEqual(r.ok, false, bad); assert.ok(r.problem.length > 10);
  }
});

function loadUi({ accepted = true, settings = SET, reply, batch = 'b1', elements = ELS } = {}) {
  const els = {}, h = {}, calls = [], hook = { shown: [], cascade: [] };
  const mk = () => ({ value: '', textContent: '', hidden: false, disabled: false, children: [], className: '', type: '', appendChild(c) { this.children.push(c); }, addEventListener(ev, f) { (this.h = this.h || {})[ev] = f; } });
  const el = (id) => (els[id] = els[id] || mk());
  el('el-ai-list'); const list = els['el-ai-list'];
  Object.defineProperty(list, 'textContent', { get() { return ''; }, set() { list.children = []; } });
  const document = { getElementById: el, createElement: mk };
  const window = {
    AiSettings: { get: () => settings }, AiConsent: { accepted: () => accepted },
    AiWire: loadWire(),
    ElementsHook: { batch: () => batch, elements: () => elements, showCases: (l) => hook.shown.push(l.map((e) => e.code)), toCascade: (l) => { hook.cascade.push(l.map((e) => e.code)); return true; } },
  };
  new Function('window', 'document', pureScript)(window, document);
  const fetch = (url, opts) => { calls.push({ url, opts }); return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ choices: [{ message: { content: reply }, finish_reason: 'stop' }] })) }); };
  new Function('window', 'document', 'fetch', 'AbortController', uiScript)(window, document, fetch, AbortController);
  return { window, els, el, calls, hook, list };
}
const GOOD = JSON.stringify({ combinations: [{ title: 'Diabetes care', why: 'Diagnosis, test, drug.', ids: [1, 2, 3] }, { title: 'Kidney', why: 'Function and disease.', ids: [5, 4] }] });

test('run: calls only the model address with the key in the header, lists the suggestions, case ids and cascade buttons act on the whole combination', async () => {
  const u = loadUi({ reply: GOOD });
  u.el('el-ai-focus').value = 'diabetes';
  await u.window.ElementAssistUi.run();
  assert.strictEqual(u.calls.length, 1); assert.strictEqual(u.calls[0].url, SET.endpoint);
  assert.strictEqual(u.calls[0].opts.credentials, 'omit'); assert.strictEqual(u.calls[0].opts.headers.Authorization, 'Bearer sk-SECRET-1');
  assert.ok(!u.calls[0].opts.body.includes('sk-SECRET-1'));
  assert.match(u.els['el-ai-status'].textContent, /2 suggested combinations/);
  assert.strictEqual(u.list.children.length, 2);
  const li = u.list.children[0], [h, why, order, show, go] = li.children;
  assert.strictEqual(h.textContent, 'Diabetes care'); assert.match(why.textContent, /not a finding/);
  assert.match(order.textContent, /Type 2 diabetes.*HbA1c.*Metformin/);
  show.h.click(); go.h.click();
  assert.deepStrictEqual(u.hook.shown, [['T2D', 'A1C', 'MET']]); assert.deepStrictEqual(u.hook.cascade, [['T2D', 'A1C', 'MET']]);
  assert.strictEqual(u.els['el-ai-cancel'].hidden, true); assert.strictEqual(u.els['el-ai-run'].disabled, false);
});

test('run refuses, without calling the model, when the disclaimer is not ticked, the settings are incomplete, or no elements are loaded', async () => {
  let u = loadUi({ reply: GOOD, accepted: false }); await u.window.ElementAssistUi.run();
  assert.strictEqual(u.calls.length, 0); assert.match(u.els['el-ai-error'].textContent, /Review tab/);
  u = loadUi({ reply: GOOD, settings: { ok: false, problems: ['Enter your API key.'] } }); await u.window.ElementAssistUi.run();
  assert.strictEqual(u.calls.length, 0); assert.match(u.els['el-ai-error'].textContent, /API key/);
  u = loadUi({ reply: GOOD, elements: [] }); await u.window.ElementAssistUi.run();
  assert.strictEqual(u.calls.length, 0); assert.match(u.els['el-ai-error'].textContent, /Choose a batch/);
});

test('an unusable reply shows a plain reason and no list; the open-settings button goes to the Review tab', async () => {
  const u = loadUi({ reply: 'sorry, I cannot' });
  let clicked = 0; u.el('tab-review').click = () => clicked++;
  await u.window.ElementAssistUi.run();
  assert.strictEqual(u.list.children.length, 0); assert.match(u.els['el-ai-error'].textContent, /not the expected list/);
  u.els['el-ai-open'].h.click(); assert.strictEqual(clicked, 1);
});
