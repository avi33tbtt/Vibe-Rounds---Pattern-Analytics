// Row D6b tests: Registry tab part 1a, the table. A small stand-in for the DOM, no browser.
// Run: node --test test/registry-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<section role="tabpanel" id="panel-registry"'), html.indexOf('<!-- END:registry -->'));
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("'rg-rows'"));
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.on = {}; this.text = ''; this.disabled = false; this.value = ''; }
  set textContent(t) { this.text = String(t); this.children = []; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(' '); }
  appendChild(c) { this.children.push(c); return c; }
  addEventListener(type, fn) { this.on[type] = fn; }
}
const tick = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
function page(reply) {
  const ids = {}, calls = [];
  const document = { getElementById: (id) => ids[id] || (ids[id] = new Node('x')), createElement: (t) => new Node(t) };
  const fetch = async (url, opts) => { calls.push([url, opts]); const a = await reply(); return { ok: a.ok, json: async () => a.j }; };
  const window = {};
  vm.runInNewContext(script, { document, window, fetch, Promise, String, Number, Math, encodeURIComponent, console });
  return { $: (id) => ids[id] || (ids[id] = new Node('x')), calls, window };
}
const P = (id, title, extra = {}) => ({ id, title, kind: 'hypothesis', current_version: 2, lifecycle: { label: 'Draft' }, ...extra });

test('the panel has the table and the script writes with textContent only', () => {
  for (const id of ['rg-refresh', 'rg-status', 'rg-rows']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.ok(!/Not built yet/.test(panel));
  assert.ok(script && !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|sessionStorage|indexedDB|eval\(/.test(script));
});

test('opening the tab reads GET /api/patterns and lists id, title, kind, version and label', async () => {
  const p = page(async () => ({ ok: true, j: { success: true, total: 2, patterns: [P('PAT-000001', 'A then B'), P('PAT-000002', '<b>x</b>', { lifecycle: { label: null }, kind: 'cascade' })] } }));
  p.$('tab-registry').on.click(); await tick();
  assert.strictEqual(p.calls[0][0], '/api/patterns?limit=50'); assert.strictEqual(p.calls[0][1].credentials, 'same-origin');
  const rows = p.$('rg-rows').children;
  assert.deepStrictEqual(rows[0].children.slice(0, 5).map((c) => c.text), ['PAT-000001', 'A then B', 'hypothesis', 'v2', 'Draft']);
  assert.deepStrictEqual(rows[1].children.slice(0, 5).map((c) => c.text), ['PAT-000002', '<b>x</b>', 'cascade', 'v2', 'no evidence run']);   // markup stays text
  assert.match(p.$('rg-status').text, /Showing 1 to 2 of 2/); assert.strictEqual(p.$('rg-refresh').disabled, false);
});

test('empty registry, server refusal and unreachable server are each explained; the list is cleared', async () => {
  let r = { ok: true, j: { success: true, total: 0, patterns: [] } };
  const p = page(async () => { if (r instanceof Error) throw r; return r; });
  p.$('rg-refresh').on.click(); await tick(); assert.match(p.$('rg-status').text, /No patterns yet/); assert.strictEqual(p.$('rg-rows').children.length, 0);
  r = { ok: false, j: { success: false, error: 'Not allowed.' } }; p.$('rg-refresh').on.click(); await tick(); assert.strictEqual(p.$('rg-status').text, 'Not allowed.');
  r = new Error('x'); p.$('rg-refresh').on.click(); await tick(); assert.match(p.$('rg-status').text, /could not be reached/); assert.strictEqual(p.$('rg-refresh').disabled, false);
});

test('a slow older answer never overwrites a newer one', async () => {
  const gates = []; let n = 0;
  const p = page(() => new Promise((res) => { gates.push(res); n++; }));
  p.$('rg-refresh').on.click(); p.$('rg-refresh').on.click(); await tick();
  gates[1]({ ok: true, j: { success: true, total: 1, patterns: [P('PAT-000002', 'new')] } }); await tick();
  gates[0]({ ok: true, j: { success: true, total: 1, patterns: [P('PAT-000001', 'old')] } }); await tick();
  assert.strictEqual(p.$('rg-rows').children[0].children[1].text, 'new');
});

// ---- Row D6c: three separate chips ----
const chips = (row) => row.children.slice(5).map((td) => td.children[0].textContent);
test('D6c: statistical, AI and human status are three separate chips in three cells, never merged', async () => {
  const pat = P('PAT-000001', 'T', { stat_status: 'insufficient_data', ai_status: { state: 'stale' }, human_status: { state: 'verified', current: false } });
  const p = page(async () => ({ ok: true, j: { success: true, total: 1, patterns: [pat] } }));
  p.$('rg-refresh').on.click(); await tick();
  const row = p.$('rg-rows').children[0];
  assert.strictEqual(row.children.length, 8);
  assert.deepStrictEqual(chips(row), ['Statistical: insufficient data', 'AI: stale (run changed)', 'Human: decision on record (older run)']);
  assert.deepStrictEqual(row.children.slice(5).map((td) => td.children[0].className), ['chip chip-stat', 'chip chip-ai', 'chip chip-human']);
  assert.ok(panel.includes('<th>Statistical</th><th>AI review</th><th>Human review</th>'));
});
test('D6c: missing or unknown statuses are shown as not reviewed, no decision, none or unknown, never as a pass', async () => {
  const rows = [P('PAT-000001', 'a'), P('PAT-000002', 'b', { stat_status: 'ok', ai_status: { state: 'error' }, human_status: { state: 'needs_investigation', current: true } }), P('PAT-000003', 'c', { ai_status: { state: 'weird' }, human_status: { state: 'toString' } })];
  const p = page(async () => ({ ok: true, j: { success: true, total: 3, patterns: rows } }));
  p.$('rg-refresh').on.click(); await tick();
  const out = p.$('rg-rows').children.map(chips);
  assert.deepStrictEqual(out[0], ['Statistical: none', 'AI: not reviewed', 'Human: no decision']);
  assert.deepStrictEqual(out[1], ['Statistical: ok', 'AI: review failed', 'Human: needs investigation']);
  assert.deepStrictEqual(out[2], ['Statistical: none', 'AI: unknown', 'Human: unknown']);
});

// ---- Row D6d: filters and paging ----
test('D6d: filters and paging go to GET /api/patterns; apply starts at the first page; next and previous move by the page size', async () => {
  const LABELS = ['Draft', 'Rejected'];
  const mkp = (n, from) => Array.from({ length: n }, (_, i) => P('PAT-' + String(from + i).padStart(6, '0'), 't' + i));
  const p = page(async () => ({ ok: true, j: { success: true, total: 60, labels: LABELS, patterns: mkp(25, 1) } }));
  p.$('rg-limit').value = '25'; p.$('rg-refresh').on.click(); await tick();
  assert.strictEqual(p.calls[0][0], '/api/patterns?limit=25');
  assert.deepStrictEqual(p.$('rg-lifecycle').children.map((o) => o.value), LABELS);            // the label list came from the server, once
  assert.deepStrictEqual([p.$('rg-prev').disabled, p.$('rg-next').disabled], [true, false]);
  p.$('rg-next').on.click(); await tick(); assert.strictEqual(p.calls[1][0], '/api/patterns?limit=25&offset=25');
  p.$('rg-next').on.click(); await tick(); assert.strictEqual(p.calls[2][0], '/api/patterns?limit=25&offset=50');
  p.$('rg-prev').on.click(); await tick(); assert.strictEqual(p.calls[3][0], '/api/patterns?limit=25&offset=25');
  p.$('rg-title').value = ' a&b '; p.$('rg-kind').value = 'cascade'; p.$('rg-lifecycle').value = 'Rejected';
  p.$('rg-apply').on.click(); await tick();
  assert.strictEqual(p.calls[4][0], '/api/patterns?title=a%26b&kind=cascade&lifecycle=Rejected&limit=25');   // typed text is encoded; the first page again
  assert.strictEqual(p.$('rg-lifecycle').children.length, 2, 'labels are not added twice');
});
test('D6d: no match says so; the page itself writes no status word for the filter', async () => {
  const p = page(async () => ({ ok: true, j: { success: true, total: 0, labels: [], patterns: [] } }));
  p.$('rg-kind').value = 'x'; p.$('rg-apply').on.click(); await tick();
  assert.match(p.$('rg-status').text, /No patterns match these filters/);
  assert.deepStrictEqual([p.$('rg-prev').disabled, p.$('rg-next').disabled], [true, true]);
  for (const id of ['rg-title', 'rg-kind', 'rg-lifecycle', 'rg-limit', 'rg-apply', 'rg-prev', 'rg-next']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.ok(!/Draft|Rejected|Needs Investigation|Revalidation/.test(panel), 'label words come from the server');
});
