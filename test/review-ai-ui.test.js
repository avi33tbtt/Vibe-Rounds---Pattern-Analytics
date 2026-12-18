// Row F3c tests: the AI assessment panel on the Review tab. Run: node --test test/review-ai-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));

test('the panel is separate from the human form, labelled advisory, with an empty state', () => {
  for (const id of ['rv-ai', 'rv-ai-h', 'rv-ai-empty', 'rv-ai-body', 'rv-ai-head', 'rv-ai-rows', 'rv-ai-conf', 'rv-ai-contra', 'rv-ai-follow', 'rv-ai-lit']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /AI assessment \(advisory only\)/);
  assert.match(panel, /cannot approve a pattern\. It never fills in your decision/);
  assert.match(panel, /Literature comparison \(model recollection, not verified citations\)/);
  assert.match(panel, /id="rv-ai-body" hidden/);
  const ai = panel.indexOf('id="rv-ai"'), form = panel.indexOf('<form id="rv-form"');
  assert.ok(ai > 0 && ai < form);
  const aiHtml = panel.slice(ai, form);
  assert.ok(!aiHtml.includes('rv-decision') && !aiHtml.includes('<form'), 'the AI panel holds no part of the form');
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html), 'values are written with textContent only');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

function page() {
  const els = {};
  class El {
    constructor() { this.kids = []; this._text = ''; this.hidden = false; this.value = ''; this.checked = false; }
    get textContent() { return this._text + this.kids.map((k) => k.textContent).join(''); }
    set textContent(v) { this._text = String(v); this.kids = []; }
    appendChild(k) { this.kids.push(k); return k; }
  }
  return { els, document: { getElementById: (id) => (els[id] = els[id] || new El()), createElement: () => new El() } };
}
function load() {
  const a = html.indexOf('(function () {\n  // Row F3c'), b = html.indexOf('(function () {\n  var tabs = ');
  assert.ok(a > 0 && b > a, 'AI script markers');
  const { els, document } = page(), window = {};
  for (const id of ['rv-pattern', 'rv-version', 'rv-evidence', 'rv-decision', 'rv-ack', 'rv-note']) document.getElementById(id);
  new Function('document', 'window', html.slice(a, b))(document, window);
  return { els, show: window.ReviewAi.show };
}
const rows = (el) => el.kids.map((tr) => tr.kids.map((c) => c.textContent));
const items = (el) => el.kids.map((li) => li.textContent);
const REVIEW = { version: 2, evidence_id: '5', model: 'model-x', prompt_version: 'P1', created_at: '2026-12-03T09:05:00.000Z', plausibility: 'questionable',
  output: { terminology_check: { result: 'partly', notes: 'one code is broader' }, interpretation: 'A is followed by B.', possible_confounders: ['Age', ' ', 7], contradicting_considerations: ['Small groups'], suggested_followups: ['Stratify by sex'], literature_comparison: 'I recall similar reports.' } };

test('it starts on "No AI review yet." and null returns to it', () => {
  const t = load();
  assert.strictEqual(t.els['rv-ai-empty'].textContent, 'No AI review yet.');
  assert.deepStrictEqual([t.els['rv-ai-empty'].hidden, t.els['rv-ai-body'].hidden], [false, true]);
  t.show(REVIEW); t.show(null);
  assert.deepStrictEqual([t.els['rv-ai-empty'].textContent, t.els['rv-ai-empty'].hidden, t.els['rv-ai-body'].hidden, t.els['rv-ai-rows'].kids.length, t.els['rv-ai-conf'].kids.length], ['No AI review yet.', false, true, 0, 0]);
});

test('a stored review is drawn with its model, prompt, time, version, run, assessment and lists', () => {
  const t = load();
  t.show(REVIEW);
  assert.deepStrictEqual([t.els['rv-ai-empty'].hidden, t.els['rv-ai-body'].hidden], [true, false]);
  assert.strictEqual(t.els['rv-ai-head'].textContent, 'Model model-x, prompt P1, 2026-12-03 09:05 UTC. Reviewed version 2, evidence run 5.');
  assert.deepStrictEqual(rows(t.els['rv-ai-rows']), [['Plausibility', 'Questionable'], ['Codes match their stated meaning', 'partly: one code is broader'], ['Interpretation', 'A is followed by B.']]);
  assert.deepStrictEqual(items(t.els['rv-ai-conf']), ['Age']);   // blanks and non-text entries are dropped
  assert.deepStrictEqual(items(t.els['rv-ai-contra']), ['Small groups']);
  assert.deepStrictEqual(items(t.els['rv-ai-follow']), ['Stratify by sex']);
  assert.strictEqual(t.els['rv-ai-lit'].textContent, 'I recall similar reports.');
});

test('it never prefills the decision, the limitations tick, the note or the pinned ids', () => {
  const t = load();
  t.els['rv-ack'].checked = false;
  t.show({ ...REVIEW, plausibility: 'plausible' });
  t.show({ ...REVIEW, plausibility: 'implausible' });
  assert.deepStrictEqual(['rv-decision', 'rv-note', 'rv-pattern', 'rv-version', 'rv-evidence'].map((id) => t.els[id].value), ['', '', '', '', '']);
  assert.strictEqual(t.els['rv-ack'].checked, false);
});

test('empty lists hide their headings; missing fields read "not stated"; an unknown plausibility word is shown as it is', () => {
  const t = load();
  t.show({ model: '', output: {}, plausibility: 'maybe' });
  assert.deepStrictEqual(rows(t.els['rv-ai-rows']), [['Plausibility', 'maybe'], ['Codes match their stated meaning', 'not stated'], ['Interpretation', 'not stated']]);
  assert.deepStrictEqual(['rv-ai-conf', 'rv-ai-contra', 'rv-ai-follow'].map((id) => t.els[id].hidden), [true, true, true]);
  assert.deepStrictEqual(['rv-ai-conf-h', 'rv-ai-contra-h', 'rv-ai-follow-h'].map((id) => t.els[id].hidden), [true, true, true]);
  assert.strictEqual(t.els['rv-ai-head'].textContent, 'Model unknown, prompt unknown.');
  assert.strictEqual(t.els['rv-ai-lit'].textContent, 'none given');
  t.show({ output: { plausibility: 'cannot_judge' } });   // the word may sit in the output
  assert.strictEqual(rows(t.els['rv-ai-rows'])[0][1], 'Cannot judge');
});

test('a failed AI review is shown as no assessment, never as a pass', () => {
  const t = load();
  t.show(REVIEW);
  t.show({ status: 'error', plausibility: 'plausible', output: { interpretation: 'x' } });
  assert.match(t.els['rv-ai-empty'].textContent, /gave no assessment\. It is not a pass\./);
  assert.deepStrictEqual([t.els['rv-ai-empty'].hidden, t.els['rv-ai-body'].hidden, t.els['rv-ai-rows'].kids.length], [false, true, 0]);
});

test('model text is shown as text, never as markup', () => {
  const t = load();
  t.show({ model: '<b>m</b>', plausibility: '<i>p</i>', output: { interpretation: '<img src=x onerror=alert(1)>', suggested_followups: ['<script>1</script>'], literature_comparison: '<u>x</u>' } });
  assert.match(t.els['rv-ai-head'].textContent, /^Model <b>m<\/b>/);
  assert.deepStrictEqual(rows(t.els['rv-ai-rows']).map((r) => r[1]), ['<i>p</i>', 'not stated', '<img src=x onerror=alert(1)>']);
  assert.deepStrictEqual(items(t.els['rv-ai-follow']), ['<script>1</script>']);
  assert.strictEqual(t.els['rv-ai-lit'].textContent, '<u>x</u>');
});
