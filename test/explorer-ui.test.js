// Row OA3: the Explorer tab list. No browser: the script runs against a small stand-in page. Run: node --test test/explorer-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:explorer -->'), html.indexOf('<!-- END:explorer -->'));
const code = html.slice(html.indexOf('/* BEGIN:explorer */'), html.indexOf('/* END:explorer */'));

test('the tab and panel exist, labelled, with the results hidden until a search', () => {
  assert.match(html, /<button role="tab" id="tab-explorer" aria-controls="panel-explorer" aria-selected="false" data-tab="explorer">Explorer<\/button>/);
  for (const id of ['ex-batch', 'ex-q', 'ex-el', 'ex-sort', 'ex-limit', 'ex-go', 'ex-status', 'ex-list', 'ex-prev', 'ex-next', 'ex-untick']) assert.ok(panel.includes(`id="${id}"`), id);
  for (const id of ['ex-batch', 'ex-q', 'ex-el', 'ex-sort', 'ex-limit']) assert.ok(panel.includes(`for="${id}"`), `label for ${id}`);
  assert.match(panel, /id="panel-explorer"[^>]*hidden>/);
  assert.match(panel, /id="ex-results" hidden>/);
  for (const v of ['case_id', 'case_id_desc', 'points_desc', 'points_asc']) assert.ok(panel.includes(`value="${v}"`), v);
  for (const v of ['25', '50', '100']) assert.ok(panel.includes(`<option value="${v}">`), v);
  for (const h of ['Tick', 'Case id', 'Data points']) assert.ok(panel.includes(`<th>${h}</th>`), h);
});

test('the script writes with textContent only and parses', () => {
  assert.ok(code.length > 500);
  assert.ok(!/innerHTML|insertAdjacentHTML|localStorage|sessionStorage/.test(code));
  assert.match(code, /td\.textContent = v/);
  new Function(code);
});

function run(handler, batches = ['demo', 'other']) {
  const make = () => ({ children: [], hidden: false, value: '', checked: false, disabled: false, listeners: {}, _t: '', attrs: {},
    get textContent() { return this._t; }, set textContent(v) { this._t = v; if (v === '') { this.children = []; if (this.tagName === undefined) this.value = this.value; } },
    appendChild(c) { this.children.push(c); if (this.isSelect && this.value === '' && c.value) this.value = c.value; return c; },
    addEventListener(t, f) { this.listeners[t] = f; }, setAttribute(k, v) { this.attrs[k] = v; } });
  const els = {}, doc = { getElementById: (id) => (els[id] = els[id] || make()), createElement: () => make() };
  els['ex-batch'] = Object.assign(make(), { isSelect: true });
  els['ex-results'] = Object.assign(make(), { hidden: true });   // the page's own hidden attribute
  els['ex-sort'] = Object.assign(make(), { value: 'case_id' });
  els['ex-limit'] = Object.assign(make(), { value: '25' });
  els['ex-q'] = Object.assign(make(), { value: '' });
  els['ex-el'] = Object.assign(make(), { value: '' });
  const calls = [];
  const fetch = (url) => { calls.push(url); return handler(url).then((j) => ({ ok: true, json: () => Promise.resolve(j) }), (e) => ({ ok: false, status: e.status, json: () => Promise.resolve({ code: e.code }) })); };
  const win = {};
  const ctx = { document: doc, fetch, Promise, window: win, JSON, Object, encodeURIComponent, Number, Array, String, ElementData: { batches: () => Promise.resolve({ batches }) } };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  const tick = () => new Promise((r) => setImmediate(r));
  const cells = () => els['ex-list'].children.map((tr) => tr.children.slice(1).map((td) => String(td.textContent)));
  return { els, calls, win, tick, cells, open: async () => { els['tab-explorer'].listeners.click(); await tick(); await tick(); }, search: async () => { els['ex-go'].listeners.click(); await tick(); await tick(); } };
}
const page = (offset, ids, total, extra = {}) => ({ success: true, offset, total, has_more: offset + ids.length < total, patients: ids.map((id, i) => ({ case_id: id, points: 10 - i, by_resource: { Observation: 3, Condition: 2 } })), ...extra });

test('opening the tab lists the batches; Search sends every field as a value and draws the page', async () => {
  const u = run(async () => page(0, ['c1', '<b>c2</b>'], 60));
  await u.open();
  assert.deepStrictEqual(u.els['ex-batch'].children.map((o) => o.textContent), ['demo', 'other']);
  assert.strictEqual(u.els['ex-results'].hidden, true, 'hidden until a search');
  u.els['ex-q'].value = ' a&b=c '; u.els['ex-el'].value = '718-7'; u.els['ex-sort'].value = 'points_desc'; u.els['ex-limit'].value = '50';
  await u.search();
  assert.strictEqual(u.calls[0], '/api/explorer/patients?batch=demo&q=a%26b%3Dc&element=718-7&sort=points_desc&limit=50&offset=0');
  assert.deepStrictEqual(u.cells(), [['1', 'c1', '10', 'Condition 2, Observation 3'], ['2', '<b>c2</b>', '9', 'Condition 2, Observation 3']]);
  assert.strictEqual(u.els['ex-results'].hidden, false);
  assert.strictEqual(u.els['ex-total'].textContent, 'Showing 1 to 2 of 60 case ids.');
  assert.deepStrictEqual([u.els['ex-prev'].disabled, u.els['ex-next'].disabled], [true, false]);
  assert.ok(u.els['ex-list'].children.every((tr) => tr.children[0].children[0].type === 'checkbox'));
});

test('Next and Previous use the query that made the page, not text typed since; ticks stay across pages; Clear ticks', async () => {
  const u = run(async (url) => page(Number(/offset=(\d+)/.exec(url)[1]), ['x'], 60));
  await u.open(); u.els['ex-q'].value = 'first'; await u.search();
  const box = u.els['ex-list'].children[0].children[0].children[0];
  box.checked = true; box.listeners.change();
  assert.strictEqual(JSON.stringify(u.win.Explorer.ticked()), '["x"]');
  assert.strictEqual(u.els['ex-count'].textContent, '1 case id ticked.');
  u.els['ex-q'].value = 'typed later';
  u.els['ex-next'].listeners.click(); await u.tick(); await u.tick();
  assert.match(u.calls[1], /q=first&.*limit=25&offset=25$/);
  assert.strictEqual(u.els['ex-prev'].disabled, false);
  assert.strictEqual(u.els['ex-list'].children[0].children[0].children[0].checked, true, 'the tick shows again on a later page');
  u.els['ex-prev'].listeners.click(); await u.tick(); await u.tick();
  assert.match(u.calls[2], /offset=0$/);
  u.els['ex-untick'].listeners.click();
  assert.strictEqual(JSON.stringify(u.win.Explorer.ticked()), '[]');
  assert.strictEqual(u.els['ex-untick'].disabled, true);
});

test('changing the batch drops the list and the ticks and hides the results; a failed first search leaves them hidden', async () => {
  const u = run(async () => page(0, ['x'], 1));
  await u.open(); await u.search();
  const box = u.els['ex-list'].children[0].children[0].children[0]; box.checked = true; box.listeners.change();
  u.els['ex-batch'].value = 'other'; u.els['ex-batch'].listeners.change();
  assert.deepStrictEqual([u.els['ex-results'].hidden, JSON.stringify(u.win.Explorer.ticked()), u.els['ex-list'].children.length], [true, '[]', 0]);
  const f = run(async () => { throw { status: 500, code: 'EXPLORER_FAILED' }; });
  await f.open(); await f.search();
  assert.strictEqual(f.els['ex-results'].hidden, true);
  assert.match(f.els['ex-status'].textContent, /could not be read \(HTTP 500, EXPLORER_FAILED\)/);
});

test('no batch: Search asks for one and sends nothing; an empty match says so; an old answer is ignored', async () => {
  const none = run(async () => page(0, [], 0), []);
  await none.open(); await none.search();
  assert.strictEqual(none.calls.length, 0);
  assert.strictEqual(none.els['ex-status'].textContent, 'Choose a batch first.');
  const empty = run(async () => page(0, [], 0));
  await empty.open(); await empty.search();
  assert.strictEqual(empty.els['ex-total'].textContent, 'No case ids match.');
  let slow; const answers = [new Promise((r) => { slow = r; }), Promise.resolve(page(0, ['new'], 1))];
  const u = run(() => answers.shift());
  await u.open(); u.els['ex-go'].listeners.click(); u.els['ex-go'].listeners.click(); await u.tick(); await u.tick();
  slow(page(0, ['old'], 1)); await u.tick(); await u.tick();
  assert.deepStrictEqual(u.cells(), [['1', 'new', '10', 'Condition 2, Observation 3']]);
});
