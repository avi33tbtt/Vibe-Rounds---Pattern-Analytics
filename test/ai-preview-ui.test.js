// Row E3c tests: the preview step on the Review tab. No network: fetch is a stub. Run: node --test test/ai-preview-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));
const a = html.indexOf('(function () {\n  // Row E3c');
const script = html.slice(a, html.indexOf('\n})();', a) + 6);

test('the section sits after the settings and before the human form, holds no form, has live regions and a read-only request box', () => {
  for (const id of ['ai-pv', 'ai-pv-h', 'ai-pv-btn', 'ai-pv-status', 'ai-pv-error', 'ai-pv-body', 'ai-pv-head', 'ai-pv-text']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /<button type="button" id="ai-pv-btn">Preview request<\/button>/);
  assert.match(panel, /id="ai-pv-status" role="status" aria-live="polite"/);
  assert.match(panel, /id="ai-pv-error" role="alert"/);
  assert.match(panel, /<pre id="ai-pv-text" tabindex="0" aria-label=/);
  assert.match(panel, /id="ai-pv-body" hidden/);
  const i = panel.indexOf('id="ai-pv"');
  assert.ok(i > panel.indexOf('id="ai-set"') && i < panel.indexOf('<form id="rv-form"'));
  assert.ok(!panel.slice(i, panel.indexOf('<form id="rv-form"')).includes('<form'));
});

test('the script has no storage, cookie, innerHTML or model call; it only talks to the ai-preview address', () => {
  assert.ok(a > 0 && script.length > 300);
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|insertAdjacentHTML|XMLHttpRequest/.test(script));
  const urls = [...script.matchAll(/fetch\(([^,]+),/g)].map((m) => m[1].trim());
  assert.deepStrictEqual(urls, ["'/api/patterns/' + encodeURIComponent(id) + '/ai-preview'"]);
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

function load({ accepted = true, id = 'PAT-000001', reply } = {}) {
  const els = {}, handlers = {}, calls = [];
  const el = (n) => (els[n] = els[n] || { value: '', textContent: '', hidden: false, disabled: false, addEventListener: (ev, f) => { (handlers[n] = handlers[n] || {})[ev] = f; } });
  el('rv-pattern').value = id;
  const window = { AiConsent: { accepted: () => accepted, value: () => (accepted ? 'PDISC-1' : undefined) } };
  const fetch = (url, opts) => { calls.push({ url, opts }); return reply(); };
  new Function('document', 'window', 'fetch', script)({ getElementById: el }, window, fetch);
  return { els, window, calls, click: () => handlers['ai-pv-btn'].click(), type: () => handlers['rv-pattern'].input(), P: window.AiPreview };
}
const OK = { success: true, request: { prompt_version: 'PAR-1', instructions: 'x', input: { pattern: { id: 'PAT-000001' } } }, schema: { type: 'object' }, preview_hash: 'a'.repeat(64), binding: { pattern_id: 'PAT-000001', version: 2, evidence_id: '4' } };
const resp = (status, j) => () => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(j) });

test('a good preview shows the exact request, the ids and the hash, and keeps them for the send step', async () => {
  const t = load({ reply: resp(200, OK) });
  await t.P.preview();
  assert.strictEqual(t.calls.length, 1);
  assert.strictEqual(t.calls[0].url, '/api/patterns/PAT-000001/ai-preview');
  assert.deepStrictEqual([t.calls[0].opts.method, t.calls[0].opts.credentials, JSON.parse(t.calls[0].opts.body)], ['POST', 'same-origin', { accept_disclaimer: 'PDISC-1' }]);
  assert.strictEqual(t.els['ai-pv-text'].textContent, JSON.stringify(OK.request, null, 2));
  assert.match(t.els['ai-pv-head'].textContent, /Pattern PAT-000001, version 2, evidence run 4\..*a{64}/);
  assert.strictEqual(t.els['ai-pv-body'].hidden, false); assert.strictEqual(t.els['ai-pv-btn'].disabled, false);
  assert.match(t.els['ai-pv-status'].textContent, /Preview ready/); assert.strictEqual(t.els['ai-pv-error'].textContent, '');
  assert.deepStrictEqual(t.P.last(), { request: OK.request, schema: OK.schema, preview_hash: OK.preview_hash, binding: OK.binding });
});

test('no pattern, a bad id or an unticked disclaimer stops before any request', async () => {
  for (const [opts, re] of [[{ id: '' }, /Open a pattern/], [{ id: 'x' }, /Open a pattern/], [{ accepted: false }, /tick the disclaimer/]]) {
    const t = load({ ...opts, reply: resp(200, OK) });
    await t.P.preview();
    assert.strictEqual(t.calls.length, 0); assert.match(t.els['ai-pv-error'].textContent, re); assert.strictEqual(t.P.last(), null);
  }
});

test('server refusals are put in plain words; unknown ones show status, code and message; a dead network is a plain line', async () => {
  for (const [status, j, re] of [[403, { success: false, code: 'DISABLED' }, /switched off/], [403, { success: false, code: 'CONSENT' }, /disclaimer must be accepted/], [409, { success: false, code: 'NO_EVIDENCE' }, /no evidence run/],
    [404, { success: false, code: 'NOT_FOUND' }, /no such pattern/], [403, { success: false, code: 'FORBIDDEN' }, /role is not allowed/], [500, { success: false, code: 'PREVIEW_FAILED', error: 'Could not prepare' }, /HTTP 500, PREVIEW_FAILED\): Could not prepare/]]) {
    const t = load({ reply: resp(status, j) });
    await t.P.preview();
    assert.match(t.els['ai-pv-error'].textContent, re); assert.strictEqual(t.P.last(), null); assert.strictEqual(t.els['ai-pv-body'].hidden, true); assert.strictEqual(t.els['ai-pv-btn'].disabled, false);
  }
  const bad = load({ reply: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new Error('x')) }) });
  await bad.P.preview(); assert.match(bad.els['ai-pv-error'].textContent, /HTTP 200/); assert.strictEqual(bad.P.last(), null);
  const dead = load({ reply: () => Promise.reject(new Error('down')) });
  await dead.P.preview(); assert.match(dead.els['ai-pv-error'].textContent, /could not be reached/); assert.strictEqual(dead.els['ai-pv-btn'].disabled, false);
});

test('changing the pattern id clears the old preview; a second click while busy does nothing', async () => {
  let release; const t = load({ reply: () => new Promise((r) => { release = () => r({ ok: true, status: 200, json: () => Promise.resolve(OK) }); }) });
  const first = t.P.preview(); const second = t.P.preview();
  assert.strictEqual(t.calls.length, 1); assert.strictEqual(t.els['ai-pv-btn'].disabled, true);
  release(); await first; await second;
  assert.ok(t.P.last());
  t.els['rv-pattern'].value = 'PAT-000002'; t.type();
  assert.strictEqual(t.P.last(), null); assert.strictEqual(t.els['ai-pv-body'].hidden, true); assert.strictEqual(t.els['ai-pv-text'].textContent, '');
});
