// Row F3b tests: the evidence summary above the human review form. Run: node --test test/review-evidence-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));

test('the panel has an empty state, a head line, a measures table and a limitations list, above the form', () => {
  for (const id of ['rv-ev', 'rv-ev-empty', 'rv-ev-body', 'rv-ev-head', 'rv-ev-stats', 'rv-ev-lim-h', 'rv-ev-lim']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /id="rv-ev-body" hidden/);
  assert.ok(panel.indexOf('id="rv-ev"') < panel.indexOf('id="rv-form"'));
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html), 'values are written with textContent only');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

function page() {
  const els = {};
  class El {
    constructor() { this.kids = []; this._text = ''; this.hidden = false; this.value = ''; }
    get textContent() { return this._text + this.kids.map((k) => k.textContent).join(''); }
    set textContent(v) { this._text = String(v); this.kids = []; }
    appendChild(k) { this.kids.push(k); return k; }
  }
  return { els, document: { getElementById: (id) => (els[id] = els[id] || new El()), createElement: () => new El() } };
}
function load() {
  const a = html.indexOf('(function () {\n  // Row F3b'), b = html.indexOf('(function () {\n  var tabs = ');
  assert.ok(a > 0 && b > a, 'evidence script markers');
  const { els, document } = page(), window = {};
  for (const id of ['rv-pattern', 'rv-version', 'rv-evidence', 'rv-decision', 'rv-ack']) document.getElementById(id);   // the form fields exist from the start
  new Function('document', 'window', html.slice(a, b))(document, window);
  return { els, show: window.ReviewEvidence.show };
}
const rows = (el) => el.kids.map((tr) => tr.kids.map((td) => td.textContent));
const items = (el) => el.kids.map((li) => li.textContent);
const PAT = { id: 'PAT-000007', kind: 'hypothesis', current_version: 2, evidence: [
  { id: '3', run_id: '11', version: 1, stats: { n: 99 }, stat_status: 'ok', created_at: '2026-12-01T00:00:00.000Z' },
  { id: '4', run_id: '12', version: 2, stats: { n: 10 }, stat_status: 'ok', created_at: '2026-12-02T08:30:00.000Z' },
  { id: '5', run_id: null, version: 2, stats: { exposed: 42, with_outcome: '<5', odds_ratio: 2.5, q: 0.03, nested: { a: 1 }, list: [1] }, stat_status: 'significant', created_at: '2026-12-03T09:05:00.000Z' }] };

test('it starts on the empty state', () => {
  const t = load();
  assert.match(t.els['rv-ev-empty'].textContent, /No pattern shown yet/);
  assert.deepStrictEqual([t.els['rv-ev-empty'].hidden, t.els['rv-ev-body'].hidden], [false, true]);
});

test('the latest run of the current version is shown: ids, run time, status, counts and standard limitations', () => {
  const t = load();
  t.show(PAT);
  assert.deepStrictEqual([t.els['rv-ev-empty'].hidden, t.els['rv-ev-body'].hidden], [true, false]);
  assert.strictEqual(t.els['rv-ev-head'].textContent, 'PAT-000007 version 2, evidence run 5, run 2026-12-03 09:05 UTC. Statistical status: significant. Only the latest run can be reviewed.');
  assert.deepStrictEqual(rows(t.els['rv-ev-stats']), [['exposed', '42'], ['with_outcome', '<5'], ['odds_ratio', '2.5'], ['q', '0.03']]);   // a masked count stays masked; objects and lists are not drawn
  assert.match(t.els['rv-ev-lim-h'].textContent, /^Standard limitations \(PD-9\)/);
  assert.strictEqual(items(t.els['rv-ev-lim']).length, 5);
  assert.deepStrictEqual([t.els['rv-pattern'].value, t.els['rv-version'].value, t.els['rv-evidence'].value], ['PAT-000007', '2', '5']);   // the decision is pinned to what is shown
});

test('it never chooses a decision or the limitations tick', () => {
  const t = load();
  t.els['rv-decision'].value = ''; t.els['rv-ack'].checked = false;
  t.show(PAT);
  assert.deepStrictEqual([t.els['rv-decision'].value, t.els['rv-ack'].checked], ['', false]);
});

test('limitations stored with the run replace the standard list; a job run id is named when present', () => {
  const t = load();
  t.show({ ...PAT, evidence: [{ ...PAT.evidence[2], run_id: '12', stats: { n: 7, limitations: ['Only one site.', '', 5] } }] });
  assert.deepStrictEqual(items(t.els['rv-ev-lim']), ['Only one site.']);
  assert.strictEqual(t.els['rv-ev-lim-h'].textContent, 'Limitations of this run:');
  assert.match(t.els['rv-ev-head'].textContent, /evidence run 5 \(job run 12\), run 2026-12-03 09:05 UTC/);
  assert.deepStrictEqual(rows(t.els['rv-ev-stats']), [['n', '7']]);
});

test('no stored counts, a bad run time, and a missing limitations field still draw', () => {
  const t = load();
  t.show({ id: 'PAT-000001', current_version: 1, evidence: [{ id: '9', version: 1, stats: {}, stat_status: 'ok', created_at: 'not a date' }] });
  assert.deepStrictEqual(rows(t.els['rv-ev-stats']), [['(no counts stored)', '']]);
  assert.strictEqual(t.els['rv-ev-head'].textContent, 'PAT-000001 version 1, evidence run 9. Statistical status: ok. Only the latest run can be reviewed.');
});

test('a pattern with no run for its current version, or nothing at all, shows the empty state and clears the old figures', () => {
  const t = load();
  t.show(PAT);
  t.show({ ...PAT, current_version: 3 });
  assert.match(t.els['rv-ev-empty'].textContent, /no evidence run for its current version/);
  assert.deepStrictEqual([t.els['rv-ev-empty'].hidden, t.els['rv-ev-body'].hidden, t.els['rv-ev-stats'].kids.length, t.els['rv-ev-lim'].kids.length], [false, true, 0, 0]);
  t.show(PAT); t.show(null);
  assert.match(t.els['rv-ev-empty'].textContent, /No pattern shown yet/);
  t.show({ id: 'PAT-000002', current_version: 1 });   // no evidence field at all
  assert.match(t.els['rv-ev-empty'].textContent, /no evidence run/);
});

test('values from the pattern are shown as text, never as markup', () => {
  const t = load();
  t.show({ id: 'PAT-000003', current_version: 1, evidence: [{ id: '2', version: 1, stats: { '<b>x</b>': '<img src=x onerror=alert(1)>', limitations: ['<script>1</script>'] }, stat_status: '<i>ok</i>', created_at: '2026-12-03T09:05:00.000Z' }] });
  assert.deepStrictEqual(rows(t.els['rv-ev-stats']), [['<b>x</b>', '<img src=x onerror=alert(1)>']]);
  assert.deepStrictEqual(items(t.els['rv-ev-lim']), ['<script>1</script>']);
  assert.match(t.els['rv-ev-head'].textContent, /Statistical status: <i>ok<\/i>\./);
});
