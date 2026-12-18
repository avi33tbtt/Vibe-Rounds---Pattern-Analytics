// Row E3f tests: the AI result card. No network. Run: node --test test/ai-result-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));
const a = html.indexOf('(function () {\n  // Row E3f');
const script = html.slice(a, html.indexOf('\n})();', a) + 6);

test('the card sits in the send section before the human form, is hidden, advisory-labelled and holds no form', () => {
  for (const id of ['ai-res', 'ai-res-h', 'ai-res-state', 'ai-res-plaus', 'ai-res-flags', 'ai-res-errors']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /id="ai-res" hidden/); assert.match(panel, /advisory only/i);
  const i = panel.indexOf('id="ai-res"');
  assert.ok(i > panel.indexOf('id="ai-send-error"') && i < panel.indexOf('<form id="rv-form"'));
  assert.ok(!panel.slice(i, panel.indexOf('<form id="rv-form"')).includes('<form'));
});

test('the script has no network, storage or innerHTML and never touches the decision form', () => {
  assert.ok(a > 0 && script.length > 800);
  assert.ok(!/fetch\(|localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|insertAdjacentHTML/.test(script));
  assert.ok(!/rv-decision|rv-ack|rv-note|rv-version|rv-evidence|rv-pattern|rv-submit/.test(script));
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

function load() {
  const els = {}, made = [];
  const el = (n) => (els[n] = els[n] || { textContent: '', hidden: true, children: [], appendChild(c) { this.children.push(c); } });
  const calls = { ai: [], tl: [] };
  const window = { ReviewAi: { show: (r) => calls.ai.push(r) }, ReviewTimeline: { show: (p) => calls.tl.push(p) } };
  const document = { getElementById: el, createElement: () => { const e = { textContent: '' }; made.push(e); return e; } };
  new Function('document', 'window', script)(document, window);
  return { els, calls, R: window.AiResult };
}
const REVIEW = { id: 9, pattern_id: 'PAT-000001', version: 2, evidence_id: '4', status: 'ok', plausibility: 'questionable', model: 'm', output: { plausibility: 'questionable' } };

test('an ok answer shows plausibility and flags as text, labelled advisory, and refreshes the AI panel and timeline', () => {
  const t = load();
  t.R.show({ success: true, ok: true, errors: [], flags: [{ type: 'causal', field: 'interpretation', text: 'causes' }, { type: 'citation_like', field: 'literature_comparison', text: '<b>x</b>' }], review: REVIEW });
  assert.strictEqual(t.els['ai-res'].hidden, false);
  assert.match(t.els['ai-res-state'].textContent, /passed the checks.*advisory/); assert.strictEqual(t.els['ai-res-plaus'].textContent, 'Plausibility: Questionable');
  assert.deepStrictEqual(t.els['ai-res-flags'].children.map((c) => c.textContent), ['Causal wording in interpretation: causes', 'Citation-like text in literature_comparison: <b>x</b>']);
  assert.strictEqual(t.els['ai-res-flags'].hidden, false); assert.strictEqual(t.els['ai-res-errors'].hidden, true);
  assert.deepStrictEqual(t.calls.ai, [REVIEW]);
  assert.deepStrictEqual(t.calls.tl, [{ id: 'PAT-000001', current_version: 2, reviews: { human: [], ai: [REVIEW] } }]);
});

test('an error row is shown as not a pass, with the reasons and no plausibility', () => {
  const t = load(), bad = { ...REVIEW, status: 'error', plausibility: undefined, output: undefined };
  t.R.show({ success: true, ok: false, errors: ['the reply is not valid JSON'], flags: [], review: bad });
  assert.match(t.els['ai-res-state'].textContent, /failed the checks.*not a pass/); assert.strictEqual(t.els['ai-res-plaus'].textContent, '');
  assert.deepStrictEqual(t.els['ai-res-errors'].children.map((c) => c.textContent), ['the reply is not valid JSON']); assert.strictEqual(t.els['ai-res-errors'].hidden, false);
  assert.strictEqual(t.calls.ai.length, 1);
});

test('no review in the answer draws nothing; hide empties and hides the card', () => {
  const t = load();
  t.R.show({ success: false }); t.R.show(null); assert.strictEqual(t.els['ai-res'].hidden, true); assert.strictEqual(t.calls.ai.length, 0); assert.strictEqual(t.calls.tl.length, 0);
  t.R.show({ ok: true, errors: [], flags: [], review: REVIEW }); t.R.hide();
  assert.strictEqual(t.els['ai-res'].hidden, true); assert.strictEqual(t.els['ai-res-state'].textContent, ''); assert.strictEqual(t.els['ai-res-flags'].children.length, 0);
});
