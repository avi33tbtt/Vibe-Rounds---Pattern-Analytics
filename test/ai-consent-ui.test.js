// Row E3b tests: the PDISC-1 disclaimer and acceptance tick on the Review tab. Run: node --test test/ai-consent-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DISCLAIMER_TEXT, DISCLAIMER_VERSION } = require('../ai-review-gate');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));
const a = html.indexOf('(function () {\n  // Row E3b');
const script = html.slice(a, html.indexOf('\n})();', a) + 6);

test('the page text equals the server disclaimer text and names its version, so the two cannot drift', () => {
  const m = panel.match(/<p id="ai-disc-text">([\s\S]*?)<\/p>/);
  assert.ok(m, 'disclaimer paragraph');
  assert.strictEqual(m[1], DISCLAIMER_TEXT);
  assert.strictEqual(DISCLAIMER_VERSION, 'PDISC-1');
  assert.match(panel, /Before you use AI review \(PDISC-1\)/);
  assert.match(panel, /not yet reviewed by legal or ethics staff/);
  assert.match(script, /var VERSION = 'PDISC-1'/);
});

test('the tick is an unticked checkbox with a label, placed before the settings and apart from every form', () => {
  assert.match(panel, /<label class="attest" for="ai-disc-ack"><input type="checkbox" id="ai-disc-ack"><span>/);
  assert.ok(!/id="ai-disc-ack"[^>]*checked/.test(panel), 'not ticked by default');
  const i = panel.indexOf('id="ai-disc"');
  assert.ok(i > panel.indexOf('id="rv-ai"') && i < panel.indexOf('id="ai-set"') && i < panel.indexOf('<form id="rv-form"'));
  assert.ok(!panel.slice(i, panel.indexOf('id="ai-set"')).includes('<form'));
});

test('the script keeps acceptance in the tick only: no storage, cookie, network or innerHTML', () => {
  assert.ok(a > 0 && script.length > 100);
  assert.ok(!/localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|XMLHttpRequest|innerHTML|insertAdjacentHTML/.test(script));
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

test('accepted() and value() follow the tick; reset() clears it', () => {
  const box = { checked: false }, window = {};
  new Function('document', 'window', script)({ getElementById: (id) => { assert.strictEqual(id, 'ai-disc-ack'); return box; } }, window);
  const C = window.AiConsent;
  assert.deepStrictEqual([C.version, C.accepted(), C.value()], ['PDISC-1', false, undefined]);
  box.checked = true;
  assert.deepStrictEqual([C.accepted(), C.value()], [true, 'PDISC-1']);
  C.reset();
  assert.deepStrictEqual([box.checked, C.accepted(), C.value()], [false, false, undefined]);
  box.checked = 'yes';
  assert.strictEqual(C.accepted(), false);   // only a real true counts
});
