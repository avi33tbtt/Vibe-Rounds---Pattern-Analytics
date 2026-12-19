// Owner ask: Save, Test connection and Clear saved on the AI settings (Review tab). No real model, no real storage. Run: node --test test/ai-settings-actions.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const grab = (start) => { const a = html.indexOf(start); assert.ok(a > 0, start); return html.slice(a, html.indexOf('\n})();', a) + 6); };
const script = grab('(function () {\n  // Row E3a2');
const wireScript = grab('(function () {\n  // Row E3d');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));
const GOOD = { provider: 'openrouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'google/gemini-2.5-flash', key: 'sk-SECRET-7' };
const NAME = 'vr.ai-settings.v1';

test('markup: three buttons and a status and error line, outside any form, and the page says the key is not sent to this server', () => {
  for (const id of ['ai-save', 'ai-test', 'ai-forget', 'ai-act-status', 'ai-act-error']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /<p id="ai-act-error" role="alert">/); assert.match(panel, /plain text/); assert.match(panel, /never sent to this server/);
  const sec = panel.slice(panel.indexOf('id="ai-set"'), panel.indexOf('<form id="rv-form"'));
  assert.ok(!sec.includes('<form'));
});

test('storage is confined to the marked block; the script has no cookie, innerHTML, or call to this server; the key is only read through AiSettings', () => {
  const block = script.slice(script.indexOf('/* BEGIN:ai-saved-settings */'), script.indexOf('/* END:ai-saved-settings */'));
  assert.ok(block.includes('localStorage'));
  const rest = script.replace(block, '');
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|insertAdjacentHTML|XMLHttpRequest/.test(rest));
  assert.deepStrictEqual([...rest.matchAll(/fetch\(([^,]+),/g)].map((m) => m[1].trim()), ['wire.url']);
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

function load({ values = GOOD, stored, noStorage = false, throwOnSet = false, reply } = {}) {
  const els = {}, handlers = {}, calls = [], store = {};
  if (stored !== undefined) store[NAME] = typeof stored === 'string' ? stored : JSON.stringify(stored);
  const el = (id) => (els[id] = els[id] || { value: '', textContent: '', addEventListener: (ev, f) => { (handlers[id] = handlers[id] || {})[ev] = f; } });
  let cur = { ...values };
  const aw = {}; new Function('window', wireScript)(aw);
  const window = {
    AiWire: aw.AiWire,
    AiSettings: {
      get: () => { const p = []; if (!cur.endpoint) p.push('Enter the model endpoint URL.'); if (!cur.model) p.push('Enter the model name.'); if (!cur.key) p.push('Enter your API key.'); return { ...cur, ok: p.length === 0, problems: p }; },
      set: (v) => { cur = { ...v }; }, provider: () => cur.provider || '',
    },
  };
  if (!noStorage) window.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { if (throwOnSet) throw new Error('quota'); store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  else Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
  const fetch = (url, opts) => { calls.push({ url, opts }); return reply(url, opts); };
  new Function('window', 'document', 'fetch', 'AbortController', script)(window, { getElementById: el }, fetch, AbortController);
  const click = (id) => handlers[id].click();
  return { els, calls, store, click, window, get cur() { return cur; } };
}
const modelOk = (text) => () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] })) });
const httpErr = (status, body) => () => Promise.resolve({ ok: false, status, text: () => Promise.resolve(JSON.stringify(body)) });

test('Save keeps provider, endpoint, model and key in the browser store only, and says so; nothing is fetched', () => {
  const u = load({ reply: modelOk('OK') });
  u.click('ai-save');
  assert.deepStrictEqual(JSON.parse(u.store[NAME]), GOOD);
  assert.match(u.els['ai-act-status'].textContent, /Saved in this browser.*plain text.*not sent to this server/);
  assert.strictEqual(u.els['ai-act-error'].textContent, ''); assert.strictEqual(u.calls.length, 0);
});

test('Save refuses incomplete settings, a blocked store, and a full store, each with a plain reason', () => {
  let u = load({ values: { ...GOOD, key: '' }, reply: modelOk('OK') }); u.click('ai-save');
  assert.match(u.els['ai-act-error'].textContent, /Not saved\. Enter your API key/); assert.ok(!(NAME in u.store));
  u = load({ noStorage: true, reply: modelOk('OK') }); u.click('ai-save'); assert.match(u.els['ai-act-error'].textContent, /did not allow storage/);
  u = load({ throwOnSet: true, reply: modelOk('OK') }); u.click('ai-save'); assert.match(u.els['ai-act-error'].textContent, /did not allow storage/);
});

test('saved settings are loaded when the page starts; a damaged copy is ignored', () => {
  const u = load({ values: {}, stored: GOOD, reply: modelOk('OK') });
  assert.deepStrictEqual(u.cur, GOOD); assert.match(u.els['ai-act-status'].textContent, /loaded from this browser/);
  for (const bad of ['not json', '[]', 'null', '"x"']) { const v = load({ values: {}, stored: bad, reply: modelOk('OK') }); assert.deepStrictEqual(v.cur, {}, bad); assert.ok(!v.els['ai-act-status'] || v.els['ai-act-status'].textContent === ''); }
  assert.deepStrictEqual(load({ values: {}, stored: { endpoint: 5, model: null }, reply: modelOk('OK') }).cur, { provider: '', endpoint: '5', model: '', key: '' });
});

test('Clear saved removes the stored copy and says what it did', () => {
  const u = load({ stored: GOOD, reply: modelOk('OK') });
  u.click('ai-forget'); assert.ok(!(NAME in u.store)); assert.match(u.els['ai-act-status'].textContent, /removed from this browser/);
  u.click('ai-forget'); assert.match(u.els['ai-act-status'].textContent, /Nothing was saved/);
  const b = load({ noStorage: true, reply: modelOk('OK') }); b.click('ai-forget'); assert.match(b.els['ai-act-error'].textContent, /did not allow storage/);
});

test('Test connection sends one small request to the model address with the key in the header only, and reports success', async () => {
  const u = load({ reply: modelOk('OK') });
  await u.window.AiSettingsActions.test();
  assert.strictEqual(u.calls.length, 1); assert.strictEqual(u.calls[0].url, GOOD.endpoint);
  assert.strictEqual(u.calls[0].opts.credentials, 'omit'); assert.strictEqual(u.calls[0].opts.headers.Authorization, 'Bearer sk-SECRET-7');
  assert.ok(!u.calls[0].opts.body.includes('sk-SECRET-7')); assert.ok(u.calls[0].opts.body.length < 500);
  assert.match(u.els['ai-act-status'].textContent, /Connected: openrouter\.ai accepted the key and model "google\/gemini-2\.5-flash"/);
  assert.strictEqual(u.els['ai-test'].textContent, 'Test connection');
});

test('Test connection explains a rejected key, a wrong model, a rate limit, an unreadable answer, a network failure; it never saves', async () => {
  const run = async (reply) => { const u = load({ reply }); await u.window.AiSettingsActions.test(); assert.ok(!(NAME in u.store)); return u.els['ai-act-error'].textContent; };
  assert.match(await run(httpErr(401, { error: { message: 'No auth' } })), /HTTP 401 \(the key was not accepted\).*No auth/);
  assert.match(await run(httpErr(404, { error: { message: 'no such model' } })), /HTTP 404 \(check the address and the model name\)/);
  assert.match(await run(httpErr(429, {})), /HTTP 429 \(rate limit or no credit\)/);
  assert.match(await run(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('<html>') })), /not readable JSON/);
  assert.match(await run(modelOk('')), /empty/);
  assert.match(await run(() => Promise.reject(new Error('x'))), /could not be reached/);
});

test('Test connection with incomplete settings makes no request; with a Claude address it uses the Claude headers', async () => {
  let u = load({ values: { ...GOOD, model: '' }, reply: modelOk('OK') }); await u.window.AiSettingsActions.test();
  assert.strictEqual(u.calls.length, 0); assert.match(u.els['ai-act-error'].textContent, /model name/);
  u = load({ values: { ...GOOD, endpoint: 'https://api.anthropic.com/v1/messages', provider: 'anthropic' }, reply: () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ type: 'message', content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn' })) }) });
  await u.window.AiSettingsActions.test();
  assert.strictEqual(u.calls[0].opts.headers['x-api-key'], 'sk-SECRET-7'); assert.match(u.els['ai-act-status'].textContent, /Connected: api\.anthropic\.com/);
});
