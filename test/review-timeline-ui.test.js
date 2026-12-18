// Row F4 tests: the review timeline and the "not a regulatory approval" line. Run: node --test test/review-timeline-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:review -->'), html.indexOf('<!-- END:review -->'));
const tl = panel.slice(panel.indexOf('id="rv-tl"'));

test('the timeline has an empty state, a table, and always says Human Verified is not a regulatory approval', () => {
  for (const id of ['rv-tl', 'rv-tl-h', 'rv-tl-note', 'rv-tl-empty', 'rv-tl-table', 'rv-tl-rows']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(tl, /id="rv-tl-table" hidden/);
  assert.match(tl, /never edited or removed/);
  assert.match(tl, /It is not a regulatory or clinical-governance approval\./);
  assert.match(tl, /named, signed-in reviewer approved the pattern in this app/);
  assert.ok(!/<button|<input|<form/.test(tl.slice(0, tl.indexOf('</div>'))), 'the timeline has no edit or delete control');
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html), 'values are written with textContent only');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

function page() {
  const els = {};
  class El {
    constructor() { this.kids = []; this._text = ''; this.hidden = false; }
    get textContent() { return this._text + this.kids.map((k) => k.textContent).join(''); }
    set textContent(v) { this._text = String(v); this.kids = []; }
    appendChild(k) { this.kids.push(k); return k; }
  }
  return { els, document: { getElementById: (id) => (els[id] = els[id] || new El()), createElement: () => new El() } };
}
function load() {
  const a = html.indexOf('(function () {\n  // Row F4'), b = html.indexOf('(function () {\n  var tabs = ');
  assert.ok(a > 0 && b > a, 'timeline script markers');
  const { els, document } = page(), window = {};
  new Function('document', 'window', html.slice(a, b))(document, window);
  return { els, show: window.ReviewTimeline.show };
}
const rows = (t) => t.els['rv-tl-rows'].kids.map((tr) => tr.kids.map((td) => td.textContent));
const H = (o) => ({ id: '1', version: 2, evidence_id: '5', decision: 'verified', note: 'ok', limitations_ack: true, reviewer: 'sita@example.org', created_at: '2026-12-03T09:00:00.000Z', ...o });
const A = (o) => ({ id: '1', version: 2, evidence_id: '5', model: 'model-x', plausibility: 'questionable', created_at: '2026-12-03T08:00:00.000Z', output: {}, ...o });

test('it starts empty, and a pattern with no reviews stays empty', () => {
  const t = load();
  assert.match(panel, /<p id="rv-tl-empty">No reviews yet\.<\/p>/);   // the words are in the page itself
  assert.deepStrictEqual([t.els['rv-tl-empty'].hidden, t.els['rv-tl-table'].hidden], [false, true]);
  t.show({ id: 'PAT-000001', current_version: 1, reviews: { human: [], ai: [] } });
  t.show({ id: 'PAT-000001', current_version: 1 });
  t.show(null);
  assert.deepStrictEqual([t.els['rv-tl-empty'].hidden, t.els['rv-tl-table'].hidden, rows(t).length], [false, true, 0]);
});

test('human and AI rows are merged newest first, with version, run, outcome, who and the note', () => {
  const t = load();
  t.show({ id: 'PAT-000001', current_version: 2, reviews: {
    ai: [A({ id: '3' })],
    human: [H({ id: '8', created_at: '2026-12-04T10:30:00.000Z', decision: 'needs_investigation', note: 'check codes' }), H({ id: '9', created_at: '2026-12-02T10:00:00.000Z', version: 1, evidence_id: '2', decision: 'rejected', note: '' })] } });
  assert.deepStrictEqual([t.els['rv-tl-empty'].hidden, t.els['rv-tl-table'].hidden], [true, false]);
  assert.deepStrictEqual(rows(t), [
    ['2026-12-04 10:30 UTC', 'Human', '2', '5', 'Needs investigation', 'sita@example.org', 'check codes'],
    ['2026-12-03 08:00 UTC', 'AI (advisory)', '2', '5', 'Plausibility: Questionable', 'model-x', ''],
    ['2026-12-02 10:00 UTC', 'Human', '1 (older)', '2', 'Rejected', 'sita@example.org', '']]);
});

test('a verification names the acknowledged limitations; a later decision does not edit the earlier one', () => {
  const t = load();
  t.show({ id: 'PAT-000001', current_version: 2, reviews: { human: [H({ id: '1' }), H({ id: '2', decision: 'rejected', created_at: '2026-12-05T09:00:00.000Z' })] } });
  const r = rows(t);
  assert.strictEqual(r.length, 2);   // both stay, the newer one first
  assert.deepStrictEqual([r[0][4], r[1][4]], ['Rejected', 'Verified (limitations acknowledged)']);
});

test('a human row without reviewer, time, version, run id or a known decision is not drawn', () => {
  const t = load();
  const good = H({ id: '1' });
  t.show({ id: 'PAT-000001', current_version: 2, reviews: { human: [good, H({ reviewer: ' ' }), H({ reviewer: undefined }), H({ created_at: 'x' }), H({ created_at: undefined }), H({ version: '2' }), H({ evidence_id: null }), H({ evidence_id: undefined }), H({ decision: 'approved' }), null, 5] } });
  assert.strictEqual(rows(t).length, 1);
  assert.strictEqual(rows(t)[0][4], 'Verified (limitations acknowledged)');
});

test('AI rows: plausibility may sit in the output; a failed review says so; unknown words stay as written; rows without time or run are dropped', () => {
  const t = load();
  t.show({ id: 'PAT-000001', current_version: 2, reviews: { ai: [
    A({ id: '1', plausibility: undefined, output: { plausibility: 'cannot_judge' }, created_at: '2026-12-01T01:00:00.000Z' }),
    A({ id: '2', status: 'error', created_at: '2026-12-02T01:00:00.000Z' }),
    A({ id: '3', plausibility: 'maybe', model: '', created_at: '2026-12-03T01:00:00.000Z' }),
    A({ id: '4', created_at: undefined }), A({ id: '5', evidence_id: undefined })] } });
  assert.deepStrictEqual(rows(t).map((r) => r[4]), ['Plausibility: maybe', 'Failed, no assessment', 'Plausibility: Cannot judge']);
  assert.strictEqual(rows(t)[0][5], 'model unknown');
});

test('rows at the same time are ordered by the newer id first; a second show replaces the first', () => {
  const t = load();
  const same = '2026-12-03T09:00:00.000Z';
  t.show({ id: 'PAT-000001', current_version: 2, reviews: { human: [H({ id: '9', created_at: same, note: 'nine' }), H({ id: '10', created_at: same, note: 'ten' })] } });
  assert.deepStrictEqual(rows(t).map((r) => r[6]), ['ten', 'nine']);
  t.show({ id: 'PAT-000002', current_version: 1, reviews: { human: [H({ id: '1', version: 1, note: 'only' })] } });
  assert.deepStrictEqual(rows(t).map((r) => r[6]), ['only']);
  t.show(null);
  assert.strictEqual(rows(t).length, 0);
});

test('names, notes and models are shown as text, never as markup', () => {
  const t = load();
  t.show({ id: 'PAT-000001', current_version: 2, reviews: { human: [H({ reviewer: '<b>x</b>', note: '<img src=x onerror=alert(1)>' })], ai: [A({ model: '<i>m</i>' })] } });
  assert.deepStrictEqual(rows(t).map((r) => [r[5], r[6]]), [['<b>x</b>', '<img src=x onerror=alert(1)>'], ['<i>m</i>', '']]);
});
