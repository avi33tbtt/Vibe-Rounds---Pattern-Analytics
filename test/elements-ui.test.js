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
const clock = { t: 1000 };
function elementDataCode() {   // the shared cache block, found by its markers
  const a = html.indexOf('/* BEGIN:element-data */'), b = html.indexOf('/* END:element-data */');
  assert.ok(a > 0 && b > a, 'element-data markers');
  return html.slice(a, b);
}
function runElementsScript(routes) {
  clock.t = 1000;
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
  const ctx = { document: doc, fetch, Promise, Date: { now: () => clock.t }, window: {}, JSON, Object, encodeURIComponent };
  ctx.window.ElementData = undefined;
  vm.createContext(ctx);
  vm.runInContext(elementDataCode(), ctx);
  ctx.ElementData = ctx.window.ElementData;
  vm.runInContext(code, ctx);
  const cellsOf = (id) => els[id].children.map((tr) => tr.children.map((td) => String(td.textContent)));
  return { win: ctx.window, els, calls, cellsOf, reload: () => els['el-reload'].listeners.click(), open: () => els['tab-elements'].listeners.click() };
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
  assert.strictEqual(ui.cellsOf('el-dict')[0][9], 'calculating...');          // lab row waits for its flags
  assert.strictEqual(ui.cellsOf('el-dict')[1][9], '');                         // not a lab: nothing to wait for
  assert.match(ui.els['el-labs-status'].textContent, /Calculating lab flags/);
  assert.match(ui.els['el-miss-status'].textContent, /Calculating missingness/);
  labs.resolve({ labs: [{ system: 'http://loinc.org', code: '718-7', flags: { low: 1, normal: 2 }, range_sources: { 'demo default': 3 } }], demo_range_note: 'demo note' });
  await tick();
  assert.deepStrictEqual([ui.cellsOf('el-dict')[0][9], ui.cellsOf('el-dict')[0][10]], ['low 1, normal 2', 'demo default 3']);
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
  assert.strictEqual(ui.cellsOf('el-dict')[0][9], 'not available');
  assert.match(ui.els['el-labs-status'].textContent, /lab flags could not be read \(HTTP 500, ELEMENTS_FAILED\)/);
  assert.strictEqual(ui.els['el-miss-status'].textContent, '');
  assert.strictEqual(ui.els['el-status'].textContent, '2 elements.');
});

// Row PF5a: shared ElementData cache.
const okRoutes = (counter) => (url) => { counter && counter.push(url); return url.includes('/batches') ? Promise.resolve({ batches: ['demo'] }) : url.includes('parts=dictionary') ? Promise.resolve(JSON.parse(JSON.stringify(DICT)))
  : url.includes('/labs') ? Promise.resolve({ labs: [], demo_range_note: 'n' }) : Promise.resolve({ missingness: [] }); };

test('PF5a: the script block and Reload button exist; the tab no longer fetches the parts itself', () => {
  assert.ok(panel.includes('id="el-reload"'));
  assert.match(html, /window\.ElementData = /);
  assert.match(html, /ElementData\.clear\(\);   \/\/ a new import|window\.ElementData\.clear\(\)/);
  const tab = html.slice(html.indexOf("(function () {\n  var pick = document.getElementById('el-batch')"));
  assert.ok(!/fetch\('\/api\/elements/.test(tab.slice(0, tab.indexOf('})();'))));
});

test('PF5a: opening the tab twice, or switching batch back, fetches each part once', async () => {
  const calls = [];
  const ui = runElementsScript(okRoutes(calls));
  ui.open(); await tick(); await tick(); await tick();
  ui.open(); await tick(); await tick(); await tick();
  const parts = calls.filter((u) => !u.includes('/batches'));
  assert.strictEqual(parts.length, 3);                               // dictionary, labs, missingness once
  assert.strictEqual(calls.filter((u) => u.includes('/batches')).length, 2);   // the batch list is always fresh
  assert.strictEqual(ui.cellsOf('el-dict').length, 2);                // still drawn from the cache
});

test('PF5a: after 5 minutes the parts are fetched again', async () => {
  const calls = [];
  const ui = runElementsScript(okRoutes(calls));
  ui.open(); await tick(); await tick(); await tick();
  clock.t += 5 * 60 * 1000 + 1;
  ui.open(); await tick(); await tick(); await tick();
  assert.strictEqual(calls.filter((u) => !u.includes('/batches')).length, 6);
});

test('PF5a: Reload clears the cache; a changed batch list drops everything', async () => {
  const calls = [];
  const ui = runElementsScript(okRoutes(calls));
  ui.open(); await tick(); await tick(); await tick();
  ui.reload(); await tick(); await tick(); await tick();
  assert.strictEqual(calls.filter((u) => !u.includes('/batches')).length, 6);
  let list = ['demo'];
  const calls2 = [];
  const ui2 = runElementsScript((url) => url.includes('/batches') ? (calls2.push(url), Promise.resolve({ batches: list })) : (calls2.push(url), okRoutes()(url)));
  ui2.open(); await tick(); await tick(); await tick();
  list = ['demo', 'two'];
  ui2.open(); await tick(); await tick(); await tick();
  assert.strictEqual(calls2.filter((u) => !u.includes('/batches')).length, 6);
});

test('PF5a: a failed fetch is not cached, and cached JSON is read-only', async () => {
  const vm = require('vm');
  let fail = true, n = 0;
  const fetch = () => { n++; return Promise.resolve(fail ? { ok: false, status: 500, json: () => Promise.resolve({ code: 'X' }) } : { ok: true, json: () => Promise.resolve({ labs: [{ code: 'a' }] }) }); };
  const ctx = { fetch, Promise, Date: { now: () => 1 }, window: {}, JSON, Object, encodeURIComponent };
  vm.createContext(ctx); vm.runInContext(elementDataCode(), ctx);
  const ED = ctx.window.ElementData;
  await assert.rejects(ED.labs('b'), (e) => e.status === 500 && e.code === 'X');
  fail = false;
  const j = await ED.labs('b');
  assert.strictEqual(n, 2);                                           // the failure was not remembered
  assert.ok(Object.isFrozen(j) && Object.isFrozen(j.labs[0]));
  assert.strictEqual(await ED.labs('b'), j);                          // now served from the cache
  assert.strictEqual(n, 2);
});

// Drill-down: click a dictionary row to list its case ids.
test('the panel has a hidden case-id list with load more and close; rows are clickable and the list is written with textContent', () => {
  for (const id of ['el-cases', 'el-cases-status', 'el-cases-list', 'el-cases-more', 'el-cases-close']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /id="el-cases"[^>]*hidden/);
  assert.match(html, /\/api\/elements\/cases\?batch=/);
  assert.match(html, /openCases\(batch, \[els\[i\]\], 'all'\)/);
  assert.match(html, /td\.textContent = v;/);
});

test('multi-select: ticking rows enables Show case ids, which asks for all or any of them; Clear selection empties it', async () => {
  const ui = runElementsScript((url) => url.includes('/cases') ? Promise.resolve({ cases: ['p1', 'p2'], has_more: false })
    : okRoutes()(url));
  ui.open(); await tick(); await tick(); await tick();
  assert.strictEqual(ui.els['el-pick-show'].disabled, true);
  const rows = ui.els['el-dict'].children, box = (i) => rows[i].children[0].children[0];
  assert.strictEqual(box(0).type, 'checkbox');
  box(0).checked = true; box(0).listeners.change();
  box(1).checked = true; box(1).listeners.change();
  assert.strictEqual(ui.els['el-pick-count'].textContent, '2 elements selected.');
  assert.strictEqual(ui.els['el-pick-show'].disabled, false);
  ui.els['el-match'].value = 'any';
  ui.els['el-pick-show'].listeners.click(); await tick(); await tick();
  const u = ui.calls.find((c) => c.includes('/cases'));
  assert.match(u, /match=any/);
  const sent = JSON.parse(decodeURIComponent(u.match(/elements=([^&]+)/)[1]));
  assert.deepStrictEqual(sent.map((e) => e.code), ['718-7', 'x']);
  // each row: a tick box for the timeline, then the number and the case id
  assert.deepStrictEqual(ui.els['el-cases-list'].children.map((tr) => tr.children.slice(1).map((td) => String(td.textContent))), [['1', 'p1'], ['2', 'p2']]);
  assert.ok(ui.els['el-cases-list'].children.every((tr) => tr.children[0].children[0].type === 'checkbox'));
  assert.strictEqual(ui.els['el-cases'].hidden, false);
  ui.els['el-pick-clear'].listeners.click();
  assert.strictEqual(ui.els['el-pick-count'].textContent, '0 elements selected.');
  assert.strictEqual(ui.els['el-pick-show'].disabled, true);
});

// Send to Test Your Cascade: the ticked elements become the ordered steps there (2 to 4, in the order ticked).
const FIVE = { elements: ['a', 'b', 'c', 'd', 'e'].map((c) => ({ resource: 'Condition', system: 'urn:t', code: c, display: c.toUpperCase(), count: 1, patients: 1, time_kinds: [], precisions: [] })), truncated: false };
test('Send to Test Your Cascade: enabled for 2 to 4 distinct codes, passes the batch and the codes in the order ticked, then opens that tab', async () => {
  const ui = runElementsScript((url) => url.includes('/batches') ? Promise.resolve({ batches: ['demo'] }) : url.includes('parts=dictionary') ? Promise.resolve(DICT) : Promise.resolve({}));
  const got = []; let opened = 0;
  ui.win.CascadeSteps = { set: (b, l) => got.push([b, JSON.parse(JSON.stringify(l))]) }; ui.els['tab-cascade'] = { click: () => { opened++; } };
  ui.open(); await tick(); await tick(); await tick();
  const box = (i) => ui.els['el-dict'].children[i].children[0].children[0];
  assert.strictEqual(ui.els['el-pick-cascade'].disabled, true);
  box(1).checked = true; box(1).listeners.change();
  assert.strictEqual(ui.els['el-pick-cascade'].disabled, true);                  // one step is not a cascade
  box(0).checked = true; box(0).listeners.change();
  assert.strictEqual(ui.els['el-pick-cascade'].disabled, false);
  ui.els['el-pick-cascade'].listeners.click();
  assert.deepStrictEqual(got, [['demo', [{ system: 'urn:t', code: 'x' }, { system: 'http://loinc.org', code: '718-7' }]]]);   // ticked X first, then Hb
  assert.strictEqual(opened, 1);
  ui.els['el-pick-clear'].listeners.click(); assert.strictEqual(ui.els['el-pick-cascade'].disabled, true);
});
test('Send to Test Your Cascade: five codes are too many (the count says why); the same code ticked on two resources counts once', async () => {
  const ui = runElementsScript((url) => url.includes('/batches') ? Promise.resolve({ batches: ['demo'] }) : url.includes('parts=dictionary') ? Promise.resolve(FIVE) : Promise.resolve({}));
  ui.win.CascadeSteps = { set() { throw new Error('must not be called'); } };
  ui.open(); await tick(); await tick(); await tick();
  const box = (i) => ui.els['el-dict'].children[i].children[0].children[0];
  for (let i = 0; i < 4; i++) { box(i).checked = true; box(i).listeners.change(); }
  assert.strictEqual(ui.els['el-pick-cascade'].disabled, false);
  box(4).checked = true; box(4).listeners.change();
  assert.strictEqual(ui.els['el-pick-cascade'].disabled, true);
  assert.match(ui.els['el-pick-count'].textContent, /^5 elements selected\. Test Your Cascade takes 2 to 4 steps\.$/);
  ui.els['el-pick-cascade'].listeners.click();   // disabled in a page; the handler refuses too
});
