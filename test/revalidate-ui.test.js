// Row G4 tests: Revalidate tab (choose patterns and batch, run as a job, comparison table, re-decide link). A small stand-in for the DOM, no browser, no database, no model.
// Run: node --test test/revalidate-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<section role="tabpanel" id="panel-revalidate"'), html.indexOf('<!-- END:revalidate -->'));
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("'rl-batch'"));
let REG = null;
class Node {
  set id(v) { this._id = v; if (REG) REG[v] = this; }
  get id() { return this._id; }
  constructor(tag) { this.tag = tag; this.children = []; this.on = {}; this.value = ''; this.text = ''; this.disabled = false; this.checked = false; this.clicks = 0; }
  set textContent(t) { this.text = String(t); this.children = []; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(' '); }
  appendChild(c) { this.children.push(c); if (c.tag === 'option' && this.value === '') this.value = c.value; return c; }
  addEventListener(type, fn) { this.on[type] = fn; }
  setAttribute() {}
  click() { this.clicks++; if (this.on.click) this.on.click(); }
  focus() { this.focused = true; }
}
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
const P = (n, extra = {}) => ({ id: `PAT-${String(n).padStart(6, '0')}`, title: `Pattern ${n}`, kind: 'association', current_version: 2, lifecycle: { label: 'Draft' }, ...extra });
const PAT = { id: 'PAT-000001', current_version: 2, versions: [{ version: 2, title: 'A with <b>B</b>' }], evidence: [
  { id: '4', version: 1, stat_status: 'supported', stats: { q: 0.5 } },
  { id: '9', version: 2, stat_status: 'supported', stats: { counts: { a: 30, b: '<5' }, effect: { lift: 2.1 }, q: 0.01, limitations: ['x'] } },
  { id: '10', version: 2, stat_status: 'weak', stats: { counts: { a: 25, b: '<5' }, effect: { lift: null }, q: 0.2 } }] };
const ITEM = { pattern_id: 'PAT-000001', version: 2, classification: 'weaker', reasons: ['effect_smaller'], evidence_id: '10', revalidation_id: '3' };

function page({ patterns = [P(1), P(2), P(3, { lifecycle: { label: null } })], start } = {}) {
  const ids = {}, calls = [], watched = [], shown = [];
  REG = ids;
  const state = { patterns };
  const document = { getElementById: (id) => ids[id] || (ids[id] = new Node('x')), createElement: (t) => new Node(t) };
  const reply = (url, opts) => {
    if (url === '/api/revalidate') return start ? start(JSON.parse(opts.body)) : { ok: true, status: 202, j: { success: true, job_id: 'j1' } };
    if (url.startsWith('/api/patterns?')) return { ok: true, status: 200, j: { success: true, total: state.patterns.length, patterns: state.patterns } };
    if (url === '/api/patterns/PAT-000001') return { ok: true, status: 200, j: { success: true, pattern: PAT } };
    return { ok: false, status: 404, j: { success: false, error: 'No.' } };
  };
  const fetch = async (url, opts = {}) => { calls.push({ url, method: opts.method || 'GET', body: opts.body }); const a = reply(url, opts); return { ok: a.ok, status: a.status, json: async () => a.j }; };
  const window = { ElementData: { batches: async () => ({ batches: ['demo', 'b2'] }) }, watchJob: (id, onDone, o) => { watched.push({ id, onDone, o }); return { stop() {} }; }, ReviewEvidence: { show: (p) => shown.push(p) } };
  vm.runInNewContext(script, { document, window, fetch, JSON, Promise, String, Object, Array, encodeURIComponent, console });
  const $ = (id) => ids[id] || (ids[id] = new Node('x'));
  return { $, calls, watched, shown, state, open: async () => { $('tab-revalidate').on.click(); await tick(); }, pick: (n, on = true) => { const b = $(`rl-c-${P(n).id}`); b.checked = on; b.on.change(); } };
}

test('the panel is built from fixed words, keeps its intro, and the script writes with textContent only', () => {
  for (const id of ['rl-batch', 'rl-title', 'rl-rows', 'rl-run', 'rl-progress', 'rl-done', 'rl-cmp-rows', 'rl-skipped', 'rl-redecide']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.ok(panel.includes('<p>Recompute verified patterns on new data; history is kept.</p>'));
  assert.ok(!/Not built yet/.test(panel));
  assert.ok(script && !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|sessionStorage|indexedDB|eval\(/.test(script));
});

test('opening the tab reads batches and patterns; a pattern with no evidence run cannot be chosen; the run needs a batch and 1 to 20 patterns', async () => {
  const p = page(); await p.open();
  assert.deepStrictEqual(p.$('rl-batch').children.map((o) => o.value), ['demo', 'b2']);
  assert.strictEqual(p.calls.find((c) => c.url.startsWith('/api/patterns?')).url, '/api/patterns?limit=200');
  assert.strictEqual(p.$('rl-rows').children.length, 3);
  assert.deepStrictEqual([1, 2, 3].map((n) => p.$(`rl-c-${P(n).id}`).disabled), [false, false, true]);
  assert.strictEqual(p.$('rl-run').disabled, true); assert.match(p.$('rl-hint').textContent, /Choose 1 to 20/);
  p.pick(1); assert.strictEqual(p.$('rl-run').disabled, false); assert.match(p.$('rl-hint').textContent, /1 pattern chosen/);
  const many = page({ patterns: Array.from({ length: 21 }, (_, i) => P(i + 1)) }); await many.open();
  for (let n = 1; n <= 21; n++) many.pick(n);
  assert.strictEqual(many.$('rl-run').disabled, true); assert.match(many.$('rl-hint').textContent, /at most 20/);
  many.pick(21, false); assert.strictEqual(many.$('rl-run').disabled, false);
});

test('run posts the batch and the chosen current versions only, shows progress, and does not start a second job meanwhile', async () => {
  const p = page(); await p.open(); p.pick(1); p.pick(2);
  p.$('rl-run').on.click(); await tick(); p.$('rl-run').on.click(); await tick();
  const posts = p.calls.filter((c) => c.method === 'POST');
  assert.strictEqual(posts.length, 1);
  assert.deepStrictEqual(JSON.parse(posts[0].body), { batch: 'demo', patterns: [{ pattern_id: 'PAT-000001', version: 2 }, { pattern_id: 'PAT-000002', version: 2 }] });
  assert.deepStrictEqual([p.watched[0].id, p.watched[0].o.host === p.$('rl-progress'), p.$('rl-run').disabled], ['j1', true, true]);
});

test('a refused start shows the server words and frees the run button', async () => {
  const p = page({ start: () => ({ ok: false, status: 429, j: { success: false, code: 'TOO_MANY_JOBS', error: 'Too many jobs are running.' } }) });
  await p.open(); p.pick(1); p.$('rl-run').on.click(); await tick();
  assert.strictEqual(p.$('rl-run-status').textContent, 'Too many jobs are running.');
  assert.strictEqual(p.watched.length, 0); assert.strictEqual(p.$('rl-run').disabled, false);
});

test('the comparison shows result words, reasons, the earlier and new run as saved (hidden stays hidden), the skipped list, and writes titles as text', async () => {
  const p = page(); await p.open(); p.pick(1); p.$('rl-run').on.click(); await tick();
  p.watched[0].onDone({ state: 'done', result: { run_id: '12', batch: 'demo', n_tests: 1, items: [ITEM], skipped: [{ pattern_id: 'PAT-000002', version: 2, code: 'no_evidence' }] } }); await tick();
  assert.match(p.$('rl-done').textContent, /Done\. Run 12 recomputed 1 pattern on batch demo and left 1 out\. Earlier runs and earlier decisions were not changed/);
  const cells = p.$('rl-cmp-rows').children[0].children.map((c) => c.textContent);
  assert.strictEqual(cells[0], 'PAT-000001 v2: A with <b>B</b>');
  assert.deepStrictEqual(cells.slice(1, 3), ['Weaker', 'effect smaller']);
  assert.strictEqual(cells[3], 'run 9: status supported; counts.a 30; counts.b <5; effect.lift 2.1; q 0.01');   // run 4 is another version; "10" is later than "9"
  assert.strictEqual(cells[4], 'run 10: status weak; counts.a 25; counts.b <5; effect.lift hidden; q 0.2');
  assert.strictEqual(p.$('rl-skipped').children[0].textContent, 'Not recomputed: PAT-000002 v2 (it has no evidence run to compare with).');
  assert.strictEqual(p.$('rl-run').disabled, false);   // the job is over: a new run can start
});

test('cancelled, failed, lost and unreadable jobs say so in plain words and show no table', async () => {
  const p = page(); await p.open(); p.pick(1);
  for (const [job, re] of [[{ state: 'cancelled' }, /^Cancelled\./], [{ state: 'failed', error: 'REVALIDATION_FAILED' }, /failed \(REVALIDATION_FAILED\)/], [{ state: 'lost' }, /restarted/], [{ state: 'unreachable' }, /could not be read/]]) {
    p.$('rl-run').on.click(); await tick();
    p.watched[p.watched.length - 1].onDone(job); await tick();
    assert.match(p.$('rl-done').textContent, re); assert.strictEqual(p.$('rl-cmp-rows').children.length, 0); assert.strictEqual(p.$('rl-run').disabled, false);
  }
});

test('Re-decide reads the pattern, hands it to the Review form and opens the Review tab; it sends no decision and starts nothing', async () => {
  const p = page(); await p.open(); p.pick(1); p.$('rl-run').on.click(); await tick();
  p.watched[0].onDone({ state: 'done', result: { run_id: '12', batch: 'demo', n_tests: 1, items: [ITEM], skipped: [] } }); await tick();
  const a = p.$('rl-cmp-rows').children[0].children[5].children[0];
  assert.strictEqual(a.textContent, 'Re-decide PAT-000001 v2');
  let stopped = false; a.on.click({ preventDefault() { stopped = true; } }); await tick();
  assert.ok(stopped); assert.deepStrictEqual(p.shown, [PAT]); assert.strictEqual(p.$('tab-review').clicks, 1); assert.strictEqual(p.$('rv-decision').focused, true);
  assert.strictEqual(p.calls.filter((c) => c.method === 'POST').length, 1);   // only the revalidation itself
  assert.ok(!p.calls.some((c) => /human-review|ai-/.test(c.url)));
});

test('choices stay when the tab is opened again, follow the current version and drop a pattern that is gone', async () => {
  const p = page(); await p.open(); p.pick(1); p.pick(2);
  p.state.patterns = [P(1, { current_version: 3 }), P(3, { lifecycle: { label: null } })]; await p.open();
  assert.strictEqual(p.$(`rl-c-${P(1).id}`).checked, true);
  p.$('rl-run').on.click(); await tick();
  assert.deepStrictEqual(JSON.parse(p.calls.find((c) => c.url === '/api/revalidate').body).patterns, [{ pattern_id: 'PAT-000001', version: 3 }]);
});
