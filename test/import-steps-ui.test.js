// Row PJ9 tests: the import screen lists every step with its state and follows the summary job. Run: node --test test/import-steps-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const IC = require('../import-client');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:data -->'), html.indexOf('<!-- END:data -->'));
const whole = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("'imp-batch'"));
const at = whole.indexOf("var batch = $('imp-batch')");
const script = whole.slice(whole.lastIndexOf('(function () {', at), whole.indexOf('\n})();', at) + 6);   // just the import section
const watchBlock = html.slice(html.indexOf('// BEGIN:watchjob'), html.indexOf('// END:watchjob'));
const tick = () => new Promise((r) => setImmediate(r));

class Node {
  constructor() { this.children = []; this.on = {}; this.value = ''; this.text = ''; this.hidden = false; this.disabled = false; this.checked = false; this.max = 1; this.attrs = {}; }
  set textContent(t) { this.text = String(t); this.children = []; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(' '); }
  get firstChild() { return this.children[0] || null; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children.splice(this.children.indexOf(c), 1); }
  addEventListener(type, fn) { this.on[type] = fn; }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute() {}
}
const resource = (i) => ({ resourceType: 'Patient', id: 'p' + i });

// parts: how many request-sized parts the files are split into; replies: one answer per part (the last repeats)
async function run({ parts = 1, replies, job } = {}) {
  const ids = {}, calls = [];
  const document = { getElementById: (id) => ids[id] || (ids[id] = new Node()), createElement: () => new Node() };
  const queue = [...replies];
  const fetch = async (url, opts) => {
    const method = (opts && opts.method) || 'GET';
    calls.push({ url, method });
    if (url === '/api/import/fhir') { const r = queue.length > 1 ? queue.shift() : queue[0]; return { ok: r.status === 200, status: r.status, json: async () => r.body }; }
    if (method === 'POST') return { ok: true, status: 200, json: async () => ({ success: true }) };
    return job ? job(url) : { ok: true, status: 200, json: async () => ({ success: true, job: { state: 'done', done: 3, total: 3, step: 'lab_flags' } }) };
  };
  const ImportClient = { ...IC, chunk: (rs) => Array.from({ length: parts }, (_, i) => ({ resources: [rs[i % rs.length]], tooLarge: false })) };
  const ctx = vm.createContext({ document, fetch, Promise, Date, JSON, Object, encodeURIComponent, setTimeout: () => 0, clearTimeout: () => {}, window: { ImportClient } });
  vm.runInContext(watchBlock, ctx);
  vm.runInContext(script, ctx);
  const $ = document.getElementById;
  $('imp-batch').value = 'demo'; $('imp-pw').value = 'pw'; $('imp-attest').checked = true;
  $('imp-files').on.change.call({ files: [{ name: 'a.json', size: 50, text: async () => JSON.stringify([resource(1), resource(2), resource(3)]) }], value: '' });
  $('imp-send').on.click();
  for (let i = 0; i < 12; i++) await tick();
  const line = (n) => $('imp-steps').children[n].textContent;
  return { $, calls, line };
}
const ok = (n, extra) => ({ status: 200, body: { success: true, imported: { Patient: 1 }, summary_job: 'job' + n, ...extra } });

test('the panel has an ordered step list and a host for the summary progress', () => {
  assert.ok(panel.includes('id="imp-steps"') && panel.includes('id="imp-summary"'));
});

test('one part: every step shows its state and the summary job is followed to done', async () => {
  const p = await run({ replies: [ok(1)] });
  assert.deepStrictEqual([0, 1, 2, 3].map(p.line), [
    'Read files: done, 3 resources in 1 part', 'Upload parts: 1 of 1 parts sent', 'Store and element view: 1 of 1 stored, element view built', 'Summaries: done']);
  assert.deepStrictEqual(p.calls.filter((c) => c.url.startsWith('/api/jobs/')), [{ url: '/api/jobs/job1', method: 'GET' }]);
  assert.match(p.$('imp-summary').textContent, /Done\./);
});

test('several parts: an older part\'s summary job is cancelled before the next part, only the last is followed', async () => {
  const p = await run({ parts: 3, replies: [ok(1), ok(2), ok(3)] });
  assert.deepStrictEqual(p.calls.filter((c) => c.method === 'POST' && c.url.startsWith('/api/jobs/')).map((c) => c.url), ['/api/jobs/job1/cancel', '/api/jobs/job2/cancel']);
  assert.deepStrictEqual(p.calls.filter((c) => c.method === 'GET' && c.url.startsWith('/api/jobs/')).map((c) => c.url), ['/api/jobs/job3']);
  assert.strictEqual(p.line(1), 'Upload parts: 3 of 3 parts sent');
  assert.strictEqual(p.line(2), 'Store and element view: 3 of 3 stored, element view built');
  // the cancel for a part goes out before that part's own request
  const order = p.calls.map((c) => (c.url === '/api/import/fhir' ? 'import' : c.method === 'POST' ? 'cancel' : 'watch')).join(',');
  assert.strictEqual(order, 'import,cancel,import,cancel,import,watch');
});

test('no summary job (none started): the step says so; a failed part stops and says nothing was stored', async () => {
  const none = await run({ replies: [ok(1, { summary_job: null })] });
  assert.strictEqual(none.line(3), 'Summaries: no job started; calculated on first use');
  assert.strictEqual(none.calls.filter((c) => c.url.startsWith('/api/jobs/')).length, 0);
  const bad = await run({ parts: 2, replies: [{ status: 503, body: { success: false, code: 'NO_DATABASE', error: 'The database is not available.' } }] });
  assert.match(bad.line(2), /part 1 failed \(NO_DATABASE\); nothing from it was stored/);
  assert.strictEqual(bad.line(1), 'Upload parts: 0 of 2 parts sent, 2 not sent');
  assert.strictEqual(bad.line(3), 'Summaries: skipped');
  assert.strictEqual(bad.calls.filter((c) => c.url === '/api/import/fhir').length, 1, 'a 503 stops the run');
});

test('a summary job that fails or is lost ends the step in plain words; the import report is unchanged', async () => {
  const p = await run({ replies: [ok(1)], job: () => ({ ok: true, status: 200, json: async () => ({ success: true, job: { state: 'failed', error: 'SUMMARY_FAILED' } }) }) });
  assert.match(p.line(3), /not finished \(failed\); they are calculated on first use/);
  assert.match(p.$('imp-status').textContent, /1 of 1 parts sent/);
});
