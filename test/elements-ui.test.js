// Row B8c tests: Elements tab. Run: node --test test/elements-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:elements -->'), html.indexOf('<!-- END:elements -->'));

test('the panel has a labelled batch picker, a dictionary table and a missingness table', () => {
  for (const id of ['el-batch', 'el-status', 'el-dict', 'el-miss']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.ok(panel.includes('for="el-batch"'));
  for (const h of ['Time kinds', 'Precision', 'No time', 'No code']) assert.ok(panel.includes(`<th>${h}</th>`), h);
});

test('the script reads the two element routes and writes with textContent only', () => {
  assert.match(html, /fetch\('\/api\/elements\/batches'/);
  assert.match(html, /encodeURIComponent\(batch\)/);
  assert.match(html, /td\.textContent = /);
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html));
});

test('every script block on the page parses', () => {
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

test('lab flags and range sources have columns, and demo ranges are labelled', () => {
  for (const h of ['Lab flags', 'Range source']) assert.ok(panel.includes(`<th>${h}</th>`), h);
  assert.match(panel, /id="el-note" hidden/);
  assert.match(html, /tally\(l\.flags\)[^\n]*tally\(l\.range_sources\)/);
  assert.match(html, /note\.textContent = [^\n]*j\.demo_range_note/);
});

// Row PF4: the dictionary shows first; lab flags and missingness fill in later with their own notes.
function runElementsScript(routes) {
  const vm = require('vm');
  // a select picks its first option, as a browser does
  const make = () => { const n = { children: [], hidden: false, value: '', listeners: {}, _t: '',
    get textContent() { return this._t; }, set textContent(v) { this._t = v; if (v === '') { this.children = []; this.value = ''; } },
    appendChild(c) { this.children.push(c); if (this.value === '' && c.value) this.value = c.value; return c; }, addEventListener(t, f) { this.listeners[t] = f; } }; return n; };
  const els = {}, doc = { getElementById: (id) => (els[id] = els[id] || make()), createElement: make };
  const src = html.slice(html.indexOf("(function () {\n  var pick = document.getElementById('el-batch')"));
  const code = src.slice(0, src.indexOf('})();') + 5);
  const calls = [];
  const fetch = (url) => { calls.push(url); const r = routes(url); return r.then((json) => ({ ok: true, json: () => Promise.resolve(json) }), (e) => ({ ok: false, status: e.status, json: () => Promise.resolve({ code: e.code }) })); };
  vm.runInNewContext(code, { document: doc, fetch, Promise });
  const cellsOf = (id) => els[id].children.map((tr) => tr.children.map((td) => String(td.textContent)));
  return { els, calls, cellsOf, open: () => els['tab-elements'].listeners.click() };
}
const defer = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return Object.assign(p, { resolve, reject }); };
const tick = () => new Promise((r) => setImmediate(r));
const DICT = { elements: [{ resource: 'Observation', system: 'http://loinc.org', code: '718-7', display: 'Hb', count: 3, patients: 2, time_kinds: ['effective'], precisions: ['day'] },
  { resource: 'Condition', system: 'urn:t', code: 'x', display: 'X', count: 1, patients: 1, time_kinds: [], precisions: [] }], truncated: false };

test('PF4: the dictionary is drawn while labs and missingness are still being calculated', async () => {
  const labs = defer(), miss = defer();
  const ui = runElementsScript((url) => url.includes('/batches') ? Promise.resolve({ batches: ['demo'] }) : url.includes('parts=dictionary') ? Promise.resolve(DICT) : url.includes('/labs') ? labs : miss);
  ui.open(); await tick(); await tick();
  assert.deepStrictEqual(ui.calls.slice(1), ['/api/elements?batch=demo&parts=dictionary', '/api/elements/labs?batch=demo', '/api/elements/missingness?batch=demo']);
  assert.strictEqual(ui.els['el-status'].textContent, '2 elements.');
  assert.strictEqual(ui.cellsOf('el-dict').length, 2);
  assert.strictEqual(ui.cellsOf('el-dict')[0][8], 'calculating...');          // lab row waits for its flags
  assert.strictEqual(ui.cellsOf('el-dict')[1][8], '');                         // not a lab: nothing to wait for
  assert.match(ui.els['el-labs-status'].textContent, /Calculating lab flags/);
  assert.match(ui.els['el-miss-status'].textContent, /Calculating missingness/);
  labs.resolve({ labs: [{ system: 'http://loinc.org', code: '718-7', flags: { low: 1, normal: 2 }, range_sources: { 'demo default': 3 } }], demo_range_note: 'demo note' });
  await tick();
  assert.deepStrictEqual([ui.cellsOf('el-dict')[0][8], ui.cellsOf('el-dict')[0][9]], ['low 1, normal 2', 'demo default 3']);
  assert.strictEqual(ui.els['el-labs-status'].textContent, '');
  assert.strictEqual(ui.els['el-note'].hidden, false);
  assert.strictEqual(ui.cellsOf('el-miss').length, 0);                         // missingness still pending
  miss.resolve({ missingness: [{ resource: 'Condition', total: 1, no_time: 0, no_code: 0, numeric_values: 0, no_unit: 0 }] });
  await tick();
  assert.deepStrictEqual(ui.cellsOf('el-miss'), [['Condition', '1', '0', '0', '0', '0']]);
  assert.strictEqual(ui.els['el-miss-status'].textContent, '');
});

test('PF4: a failed part gets its own note and the rest still shows', async () => {
  const ui = runElementsScript((url) => url.includes('/batches') ? Promise.resolve({ batches: ['demo'] }) : url.includes('parts=dictionary') ? Promise.resolve(DICT)
    : url.includes('/labs') ? Promise.reject({ status: 500, code: 'ELEMENTS_FAILED' }) : Promise.resolve({ missingness: [] }));
  ui.open(); await tick(); await tick(); await tick();
  assert.strictEqual(ui.cellsOf('el-dict').length, 2);
  assert.strictEqual(ui.cellsOf('el-dict')[0][8], 'not available');
  assert.match(ui.els['el-labs-status'].textContent, /lab flags could not be read \(HTTP 500, ELEMENTS_FAILED\)/);
  assert.strictEqual(ui.els['el-miss-status'].textContent, '');
  assert.strictEqual(ui.els['el-status'].textContent, '2 elements.');
});
