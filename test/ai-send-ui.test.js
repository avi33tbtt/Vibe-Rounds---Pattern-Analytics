// Row E3e tests: the send step on the Review tab. No network: both fetch calls are stubs. Run: node --test test/ai-send-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));
const cut = (tag) => { const a = html.indexOf(`(function () {\n  // Row ${tag}`); return html.slice(a, html.indexOf('\n})();', a) + 6); };
const script = cut('E3e'), wireScript = cut('E3d');

test('the send section sits between the preview and the human form, has live regions, a hidden cancel and a disabled send button', () => {
  for (const id of ['ai-send', 'ai-send-h', 'ai-send-to', 'ai-send-btn', 'ai-send-cancel', 'ai-send-status', 'ai-send-error']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /id="ai-send-btn" disabled>/); assert.match(panel, /id="ai-send-cancel" hidden>/);
  assert.match(panel, /id="ai-send-status" role="status" aria-live="polite"/); assert.match(panel, /id="ai-send-error" role="alert"/);
  const i = panel.indexOf('id="ai-send"');
  assert.ok(i > panel.indexOf('id="ai-pv"') && i < panel.indexOf('<form id="rv-form"'));
  assert.ok(!panel.slice(i, panel.indexOf('<form id="rv-form"')).includes('<form'));
  assert.ok(!panel.includes('not built yet (row E3)'));
});

test('the script has no storage, cookie or innerHTML; it calls only the model address from AiWire.build and the ai-result address; the key never goes to this server', () => {
  assert.ok(script.length > 800);
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|insertAdjacentHTML|XMLHttpRequest/.test(script));
  const urls = [...script.matchAll(/fetch\(([^,]+),/g)].map((m) => m[1].trim());
  assert.deepStrictEqual(urls, ['wire.url', "'/api/patterns/' + encodeURIComponent(p.binding.pattern_id) + '/ai-result'"]);
  assert.ok(!/\.key\b/.test(script));
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

const PREVIEW = { request: { prompt_version: 'PAR-1', instructions: 'Reply with JSON.', input: { pattern: { id: 'PAT-000001' } } }, schema: { type: 'object' }, preview_hash: 'd'.repeat(64), binding: { pattern_id: 'PAT-000001', version: 2, evidence_id: '4' } };
const SET = { endpoint: 'https://api.example.org/v1/chat/completions', model: 'model-x', key: 'sk-SECRET-9', ok: true, problems: [] };
const modelOk = (text) => ({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] })) });
const serverOk = (b, status = 201) => ({ ok: status < 400, status, json: () => Promise.resolve(b) });

function load({ preview = PREVIEW, settings = SET, accepted = true, model, server } = {}) {
  const els = {}, handlers = {}, calls = [];
  const el = (n) => (els[n] = els[n] || { value: '', textContent: '', hidden: false, disabled: false, addEventListener: (ev, f) => { (handlers[n] = handlers[n] || {})[ev] = f; } });
  let cleared = 0;
  const window = {
    AiPreview: { last: () => preview, clear: () => { cleared++; } }, AiSettings: { get: () => settings }, AiConsent: { accepted: () => accepted },
  };
  new Function('window', wireScript)(window);
  const fetch = (url, opts) => { calls.push({ url, opts }); return url.startsWith('/api/') ? server(url, opts) : model(url, opts); };
  new Function('document', 'window', 'fetch', 'AbortController', script)({ getElementById: el }, window, fetch, AbortController);
  return { els, calls, window, S: window.AiSend, click: (n) => handlers[n].click(), cleared: () => cleared };
}

test('a good send calls the model with the previewed request, then posts hash, model and reply text to ai-result', async () => {
  const reply = JSON.stringify({ plausibility: 'plausible' });
  const t = load({ model: () => Promise.resolve(modelOk(reply)), server: () => Promise.resolve(serverOk({ success: true, ok: true, review: { id: 1 }, errors: [], flags: [] })) });
  assert.strictEqual(t.els['ai-send-btn'].disabled, false); assert.match(t.els['ai-send-to'].textContent, /api\.example\.org/);
  await t.S.send();
  assert.strictEqual(t.calls.length, 2);
  const [m, s] = t.calls;
  assert.strictEqual(m.url, SET.endpoint); assert.strictEqual(m.opts.credentials, 'omit'); assert.strictEqual(m.opts.headers.Authorization, 'Bearer sk-SECRET-9');
  const sent = JSON.parse(m.opts.body);
  assert.deepStrictEqual(sent.messages.map((x) => x.role), ['system', 'user']); assert.strictEqual(sent.messages[0].content, PREVIEW.request.instructions);
  assert.strictEqual(s.url, '/api/patterns/PAT-000001/ai-result'); assert.strictEqual(s.opts.credentials, 'same-origin');
  assert.deepStrictEqual(JSON.parse(s.opts.body), { preview_hash: 'd'.repeat(64), model: 'model-x', reply });
  assert.ok(!s.opts.body.includes('sk-SECRET-9') && !JSON.stringify(s.opts.headers).includes('sk-SECRET-9'));
  assert.match(t.els['ai-send-status'].textContent, /saved.*advisory/); assert.strictEqual(t.els['ai-send-error'].textContent, '');
  assert.strictEqual(t.S.last().ok, true); assert.strictEqual(t.S.last().http, 201); assert.strictEqual(t.cleared(), 1);
  assert.strictEqual(t.els['ai-send-cancel'].hidden, true);
});

test('a reply that fails the server checks is reported as an error row, not a pass', async () => {
  const t = load({ model: () => Promise.resolve(modelOk('{}')), server: () => Promise.resolve(serverOk({ success: true, ok: false, review: { id: 2 }, errors: ['x'], flags: [] })) });
  await t.S.send();
  assert.match(t.els['ai-send-status'].textContent, /error row, not as a pass/); assert.strictEqual(t.S.last().body.ok, false);
});

test('nothing is sent without a preview, the tick or complete settings', async () => {
  for (const [opts, re] of [[{ preview: null }, /Preview the request first/], [{ accepted: false }, /tick the disclaimer/], [{ settings: { ok: false, problems: ['Enter your API key.'] } }, /API key/]]) {
    const t = load({ ...opts, model: () => assert.fail('no call'), server: () => assert.fail('no call') });
    await t.S.send(); assert.strictEqual(t.calls.length, 0); assert.match(t.els['ai-send-error'].textContent, re);
  }
});

test('network failure, model HTTP error, unreadable answer and empty reply each give a plain line and leave the preview usable', async () => {
  const cases = [
    [() => Promise.reject(new TypeError('Failed to fetch')), /could not be reached/],
    [() => Promise.resolve({ ok: false, status: 401, text: () => Promise.resolve(JSON.stringify({ error: { message: 'bad key' } })) }), /HTTP 401.*bad key/],
    [() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('<html>oops') }), /not readable JSON/],
    [() => Promise.resolve(modelOk('   ')), /reply was empty/],
  ];
  for (const [model, re] of cases) {
    const t = load({ model, server: () => assert.fail('no server call') });
    await t.S.send();
    assert.match(t.els['ai-send-error'].textContent, re); assert.strictEqual(t.calls.length, 1); assert.strictEqual(t.cleared(), 0); assert.strictEqual(t.els['ai-send-btn'].disabled, false); assert.strictEqual(t.S.last(), null);
  }
});

test('server refusals and a dead server after the model answered are plain lines', async () => {
  for (const [status, b, re] of [[409, { success: false, code: 'NO_PREVIEW' }, /Preview the request again/], [403, { success: false, code: 'DISABLED' }, /switched off/], [500, { success: false, code: 'RESULT_FAILED' }, /HTTP 500, RESULT_FAILED/]]) {
    const t = load({ model: () => Promise.resolve(modelOk('{"a":1}')), server: () => Promise.resolve(serverOk(b, status)) });
    await t.S.send(); assert.match(t.els['ai-send-error'].textContent, re); assert.strictEqual(t.S.last().ok, false);
  }
  const dead = load({ model: () => Promise.resolve(modelOk('{"a":1}')), server: () => Promise.reject(new Error('down')) });
  await dead.S.send(); assert.match(dead.els['ai-send-error'].textContent, /server could not be reached/); assert.strictEqual(dead.els['ai-send-btn'].disabled, false);
});

test('cancel aborts the model call, shows cancelled, saves nothing; a second click while busy does nothing', async () => {
  let sig; const t = load({ model: (u, o) => new Promise((_, rej) => { sig = o.signal; o.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))); }), server: () => assert.fail('no server call') });
  const run = t.S.send();
  assert.strictEqual(t.els['ai-send-cancel'].hidden, false); assert.strictEqual(t.els['ai-send-btn'].disabled, true); assert.match(t.els['ai-send-status'].textContent, /Waiting for the model at api\.example\.org/);
  await t.S.send(); assert.strictEqual(t.calls.length, 1);
  t.click('ai-send-cancel'); await run;
  assert.strictEqual(sig.aborted, true); assert.match(t.els['ai-send-error'].textContent, /Cancelled/); assert.strictEqual(t.els['ai-send-cancel'].hidden, true); assert.strictEqual(t.els['ai-send-btn'].disabled, false); assert.strictEqual(t.cleared(), 0);
});

test('the send button is disabled while there is no preview', () => {
  const t = load({ preview: null, model: () => assert.fail('x'), server: () => assert.fail('x') });
  assert.strictEqual(t.els['ai-send-btn'].disabled, true); assert.strictEqual(t.els['ai-send-to'].textContent, '');
});
