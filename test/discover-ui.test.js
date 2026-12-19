// Row C13 tests: Discover tab part 1 (batch, kinds, scope, parameters with the demo-value banner, run and progress). A small stand-in for the DOM, no browser.
// Run: node --test test/discover-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { DEMO_PARAMS } = require('../run');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<section role="tabpanel" id="panel-discover"'), html.indexOf('<!-- END:discover -->'));
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("'dc-batch'"));

let REG = null;   // the page's id table: an element made by the script is found by id once it has one (as in a real page)
class Node {
  set id(v) { this._id = v; if (REG) REG[v] = this; }
  get id() { return this._id; }
  constructor(tag) { this.tag = tag; this.children = []; this.on = {}; this.value = ''; this.text = ''; this.hidden = false; this.disabled = false; this.checked = false; this.attrs = {}; this.style = {}; }
  set textContent(t) { this.text = String(t); this.children = []; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(' '); }
  appendChild(c) { this.children.push(c); if (c.tag === 'option' && this.value === '') this.value = c.value; return c; }
  addEventListener(type, fn) { this.on[type] = fn; }
  setAttribute(k, v) { this.attrs[k] = v; }
}
const tick = () => new Promise((r) => setImmediate(r));
const MISS = [{ resource: 'Condition', total: 120, no_time: 7, no_code: 0, numeric_values: 0, no_unit: 0 }, { resource: 'Observation', total: 300, no_time: 12, no_code: '<5', numeric_values: 280, no_unit: 9 }];
const MISS_ASKED = []; let MISS_FAIL = false;
const ELEMENTS = [{ system: 'S', code: 'dm2', display: 'Diabetes' }, { system: 'S', code: 'hba1c', display: 'HbA1c' }, { system: 'S', code: 'ins', display: 'Insulin' }];

function page({ start, job, dict, labs } = {}) {
  const ids = {}, sent = [], watched = [];
  REG = ids;
  const document = { getElementById: (id) => ids[id] || (ids[id] = new Node('x')), createElement: (t) => new Node(t), createElementNS: (ns, t) => new Node(t) };
  const ElementData = { batches: async () => ({ batches: ['demo'] }), dictionary: async () => ({ elements: dict || ELEMENTS, truncated: false }), ...(labs ? { labs: async () => ({ labs }) } : {}), missingness: async (b) => { if (MISS_FAIL) throw new Error('no'); MISS_ASKED.push(b); return { missingness: MISS }; } };
  const fetch = async (url, opts) => { const sentBody = opts && opts.body ? JSON.parse(opts.body) : null; sent.push({ url, body: sentBody }); const a = start ? start(url, sentBody) : { ok: true, j: { success: true, job_id: 'j1' } }; return { ok: a.ok, json: async () => a.j }; };
  const window = { ElementData, watchJob: (id, onDone, o) => { watched.push({ id, onDone, o }); return { stop() {} }; } };
  vm.runInNewContext(script, { document, window, fetch, JSON, Number, isFinite, Promise, String, Object, Array, console });
  const $ = (id) => ids[id] || (ids[id] = new Node('x'));
  const tick2 = async () => { for (let i = 0; i < 5; i++) await tick(); };
  const choose = (k, on = true) => { $(`dc-k-${k}`).checked = on; $(`dc-k-${k}`).on.change(); };
  const type = (id, v) => { $(id).value = v; $(id).on.input && $(id).on.input(); $(id).on.change && $(id).on.change(); };
  return { $, window, sent, watched, tick2, choose, type };
}

test('the panel is built from fixed words; the script writes with textContent only and keeps nothing in the browser', () => {
  for (const id of ['dc-batch', 'dc-kinds', 'dc-scope', 'dc-groups', 'dc-banner', 'dc-params', 'dc-run', 'dc-progress', 'dc-done']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.ok(!/Not built yet/.test(panel));
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|sessionStorage|indexedDB|eval\(/.test(script));
});

test('the demo values in the page are the demo values of run.js (so the banner is honest)', () => {
  const block = html.slice(html.indexOf('/* BEGIN:discover-demo */'), html.indexOf('/* END:discover-demo */'));
  const ctx = {}; vm.runInNewContext(block + ';this.DEMO = DEMO;', ctx);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.DEMO)), JSON.parse(JSON.stringify(DEMO_PARAMS)));
});

test('nothing chosen: no run; a kind with only demo values shows the demo banner and runs with the batch, kind and typed numbers', async () => {
  const p = page(); await p.tick2();
  assert.strictEqual(p.$('dc-run').disabled, true);
  assert.match(p.$('dc-errors').textContent, /at least one kind/);
  p.choose('association'); await p.tick2();
  assert.strictEqual(p.$('dc-run').disabled, false);
  assert.match(p.$('dc-banner').textContent, /^Demo values:/);
  p.$('dc-run').on.click(); await p.tick2();
  assert.strictEqual(p.sent[0].url, '/api/discover');
  assert.deepStrictEqual([p.sent[0].body.batch, p.sent[0].body.kinds, p.sent[0].body.targets, p.sent[0].body.scope], ['demo', ['association'], {}, undefined]);
  assert.deepStrictEqual(p.sent[0].body.params.association, DEMO_PARAMS.association);
  assert.deepStrictEqual([p.watched[0].id, p.$('dc-run').disabled], ['j1', true]);   // progress is shown and a second run is not started meanwhile
});

test('a changed value turns the banner into the list of changes; a word where a number is needed blocks the run', async () => {
  const p = page(); await p.tick2(); p.choose('association');
  p.type('dc-p-association-min_exposed', '30');
  assert.match(p.$('dc-banner').textContent, /^Changed from the demo values: association\.min_exposed/);
  p.type('dc-p-association-q_max', 'abc');
  assert.match(p.$('dc-errors').textContent, /q max must be a number/);
  assert.strictEqual(p.$('dc-run').disabled, true);
});

test('temporal needs its unit and two elements; outlier needs kind and unit, and an interval is in days with two events', async () => {
  const p = page(); await p.tick2(); p.choose('temporal'); p.choose('outlier');
  assert.match(p.$('dc-errors').textContent, /unit of the lab is needed/); assert.match(p.$('dc-errors').textContent, /Outliers: the unit is needed/);
  p.type('dc-p-temporal-unit', 'mg/dL'); p.type('dc-p-outlier-unit', 'mg/dL'); p.type('dc-t-temporal-anchor', '0'); p.type('dc-t-temporal-lab', '1'); p.type('dc-t-outlier-lab', '1');
  p.$('dc-run').on.click(); await p.tick2();
  let b = p.sent[0].body;
  assert.deepStrictEqual([b.targets.temporal, b.targets.outlier, b.params.temporal.unit, b.params.outlier.kind], [[{ anchor: { system: 'S', code: 'dm2' }, lab: { system: 'S', code: 'hba1c' } }], { lab: { system: 'S', code: 'hba1c' } }, 'mg/dL', 'value']);
  const q = page(); await q.tick2(); q.choose('outlier'); q.type('dc-p-outlier-kind', 'interval'); q.type('dc-t-outlier-from', '0'); q.type('dc-t-outlier-to', '2');
  assert.deepStrictEqual([q.$('dc-p-outlier-unit').value, q.$('dc-p-outlier-unit').disabled, q.$('dc-t-outlier-lab').disabled, q.$('dc-run').disabled], ['days', true, true, false]);
  q.$('dc-run').on.click(); await q.tick2();
  b = q.sent[0].body;
  assert.deepStrictEqual([b.params.outlier, b.targets.outlier], [{ z_min: 3.5, min_n: 20, max_items: 100, kind: 'interval', unit: 'days' }, { from: { system: 'S', code: 'dm2' }, to: { system: 'S', code: 'ins' } }]);
});

test('scope: code groups are read line by line (system|code, a blank line between groups) and a bad group blocks the run', async () => {
  const p = page(); await p.tick2(); p.choose('association'); p.type('dc-scope', 'groups');
  assert.match(p.$('dc-errors').textContent, /at least one group/);
  p.type('dc-groups', 'S|dm2\nS|ins\n\nS|hba1c');
  assert.match(p.$('dc-errors').textContent, /Group 2 needs 2 or more/);
  p.type('dc-groups', 'S|dm2\nS|ins\n\nS|hba1c\nbad line'); assert.match(p.$('dc-errors').textContent, /must be system\|code/);
  p.type('dc-groups', 'S|dm2\nS|ins\n\nS|hba1c\nS|x');
  p.$('dc-run').on.click(); await p.tick2();
  assert.deepStrictEqual(p.sent[0].body.scope, { mode: 'groups', groups: [[{ system: 'S', code: 'dm2' }, { system: 'S', code: 'ins' }], [{ system: 'S', code: 'hba1c' }, { system: 'S', code: 'x' }]] });
});

test('the end of the job: done keeps the masked result for part 2 and says so in plain words; refusal, failure and cancel are explained and the run can be started again', async () => {
  const p = page(); await p.tick2(); p.choose('association'); p.$('dc-run').on.click(); await p.tick2();
  p.watched[0].onDone({ state: 'done', result: { run_id: '9', n_tests: 4, results: {} } });
  assert.deepStrictEqual([p.window.discoverResult.run_id, p.$('dc-run').disabled], ['9', false]);
  assert.match(p.$('dc-done').textContent, /Run 9 made 4 tests/);
  p.$('dc-run').on.click(); await p.tick2(); assert.strictEqual(p.window.discoverResult, null, 'a new run clears the old result');
  p.watched[1].onDone({ state: 'cancelled' }); assert.match(p.$('dc-done').textContent, /Cancelled/);
  p.$('dc-run').on.click(); await p.tick2(); p.watched[2].onDone({ state: 'failed', error: 'BAD_RUN' }); assert.match(p.$('dc-done').textContent, /failed \(BAD_RUN\)/);
  const r = page({ start: () => ({ ok: false, j: { success: false, error: 'Too many jobs are running. Wait for one to finish or cancel it.' } }) }); await r.tick2(); r.choose('association'); r.$('dc-run').on.click(); await r.tick2();
  assert.match(r.$('dc-run-status').textContent, /Too many jobs/); assert.strictEqual(r.$('dc-run').disabled, false); assert.strictEqual(r.watched.length, 0);
});

test('what the page sends is accepted by the server-side readers (readRunParams, readTargets, readScope), for every kind at once', async () => {
  const { readRunParams } = require('../run');
  const D = require('../discover-routes');
  const p = page(); await p.tick2();
  for (const k of ['association', 'sequence', 'temporal', 'rate', 'unexpected', 'rare', 'outlier', 'cascade']) p.choose(k);
  p.type('dc-p-temporal-unit', 'mg/dL'); p.type('dc-p-outlier-unit', 'mg/dL'); p.type('dc-scope', 'groups'); p.type('dc-groups', 'S|dm2\nS|ins');
  p.$('dc-run').on.click(); await p.tick2();
  const b = p.sent[0].body, read = readRunParams(b.kinds, b.params);
  assert.deepStrictEqual([read.demo_values, read.changed], [true, []]);   // only the data-specific settings were added: the rest is still the demo values
  assert.deepStrictEqual(Object.keys(D.readTargets(b.kinds, b.targets, read.params)).sort(), ['outlier', 'rate', 'temporal']);
  assert.strictEqual(D.readScope(b.scope).groups.length, 1);
});

// ---- Row C14a: candidates list ----
const cell = (n) => (n < 5 ? '<5' : n);
const mk = (a, b, q, table, status = 'supported') => ({ pair: { a: { system: 'S', code: a }, b: { system: 'S', code: b }, patients_a: 40, patients_b: 40 }, rule: { table }, q, status, reasons: [] });
test('C14a: the result is listed per kind group, best q first, with names, status, q and masked counts (never 0)', async () => {
  const p = page(); await p.tick2(); p.choose('association'); await p.tick2();
  p.$('dc-run').on.click(); await p.tick2();
  const result = { run_id: 9, n_tests: 4, results: {
    association: { items: [mk('hba1c', 'ins', 0.04, { a: 30, b: cell(2), c: 10, d: 50 }), mk('dm2', 'ins', 0.001, { a: 30, b: 10, c: 10, d: 50 }), mk('dm2', 'hba1c', null, { a: null }, 'insufficient_data')] },
    sequence: { items: [{ ...mk('dm2', 'hba1c', 0.2, { a_then_b: 30, b_then_a: '<5' }), q: 0.2 }] },
    anomaly: { unexpected: { items: [{ pair: { a: { system: 'S', code: 'dm2' }, b: { system: 'S', code: 'ins' } }, q: 0.01, residual: 3, table: { a: 30, b: '<5' }, masked: true }] }, rare: { items: [] }, outliers: null } } };
  p.watched[0].onDone({ state: 'done', result });
  const text = p.$('dc-cands').textContent;
  assert.match(text, /Associations \(3\)/); assert.match(text, /Sequences \(1\)/); assert.match(text, /Unexpected combinations \(1\)/); assert.match(text, /Rare combinations \(0\)/);
  assert.ok(text.indexOf('Diabetes (dm2) with Insulin (ins)') < text.indexOf('HbA1c (hba1c) with Insulin (ins)'), 'best q first');
  assert.ok(text.indexOf('HbA1c (hba1c) with Insulin (ins)') < text.indexOf('Diabetes (dm2) with HbA1c (hba1c)'), 'no q last');
  assert.match(text, /b <5/); assert.match(text, /a hidden/); assert.match(text, /status: insufficient_data \| q hidden/); assert.match(text, /needs investigation/);
  assert.ok(!/ 0[ ,|]|: 0\b/.test(text.replace(/q 0\.\d+|q \d\.\de-\d/g, '')), 'a hidden number is never shown as 0');
  p.$('dc-run').on.click(); await p.tick2(); assert.strictEqual(p.$('dc-cands').textContent, '', 'a new run clears the old list');
});
test('C14a: top 50 per group, "show all" lists the rest; the script still has no innerHTML', async () => {
  const p = page(); await p.tick2(); p.choose('association'); await p.tick2(); p.$('dc-run').on.click(); await p.tick2();
  const items = Array.from({ length: 60 }, (_, i) => mk('dm2', 'ins', (i + 1) / 1000, { a: 30 }));
  p.watched[0].onDone({ state: 'done', result: { run_id: 1, n_tests: 60, results: { association: { items } } } });
  const sec = p.$('dc-cands').children[1], ul = sec.children[1];
  assert.strictEqual(ul.children.length, 50); const btn = sec.children[2]; assert.strictEqual(btn.text, 'Show all 60');
  btn.on.click(); assert.strictEqual(ul.children.length, 60);
  assert.ok(panel.includes('id="dc-cands"') && !/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

// ---- Row C14b: evidence card ----
async function withResult(results, extra = {}, start, kinds = ['association']) {
  const p = page({ start }); await p.tick2(); kinds.forEach((k) => p.choose(k)); await p.tick2(); p.$('dc-run').on.click(); await p.tick2();
  const result = { run_id: 9, n_tests: 3, demo_values: true, changed: [], results, ...extra };
  p.window.discoverResult = null; p.watched[0].onDone({ state: 'done', result });
  const click = (key, n = 0) => p.$('dc-c-' + key).children[1].children[n].children[0].on.click();
  return { p, click, card: () => p.$('dc-evidence').textContent.replace(/\s+/g, ' ') };
}
test('C14b: a click on a candidate shows its 2x2 counts, effect numbers, status, reasons, run id and the demo-values flag', async () => {
  const x = { ...mk('dm2', 'ins', 0.001, { a: 30, b: '<5', c: 10, d: 50 }), stats: { support: 0.3, lift: 1.875, odds_ratio: 15, or_ci95: [5.59, 40.2], p: 7.4e-8, direction: 'positive' } };
  const { click, card } = await withResult({ association: { items: [x] } });
  click('association');
  const t = card();
  assert.match(t, /Evidence: Diabetes \(dm2\) with Insulin \(ins\)/); assert.match(t, /Associations/); assert.match(t, /Status: supported/); assert.match(t, /Reasons: none given/);
  assert.match(t, /First element: seen 30 <5/); assert.match(t, /First element: not seen 10 50/);
  assert.match(t, /lift: 1\.875/); assert.match(t, /odds ratio: 15/); assert.match(t, /or ci95: 5\.59 to 40\.2/); assert.match(t, /p: 7\.40e-8/); assert.match(t, /direction: positive/);
  assert.match(t, /Run: 9/); assert.match(t, /Demo values \(not tuned for real data\)/); assert.match(t, /never shows a cause/);
  assert.ok(!/cause[sd]? by|because|leads to|drives|results in/i.test(t.replace('never shows a cause', '')), 'no cause wording');
});
test('C14b: hidden numbers stay hidden, reasons are listed, a changed setting is named, other kinds show their own counts', async () => {
  const bad = { ...mk('dm2', 'ins', null, { a: null, b: '<5', c: '<5', d: 50 }, 'insufficient_data'), stats: null, reasons: ['too_few_exposed', 'cell_under_5'] };
  const seq = { ...mk('dm2', 'hba1c', null, { a_then_b: 30, b_then_a: '<5', same_day: '<5' }), stats: { ordered: 36, direction: 'a_first', ratio: null, p: null } };
  const { click, card } = await withResult({ association: { items: [bad] }, sequence: { items: [seq] } }, { demo_values: false, changed: ['association.min_exposed'] });
  click('association'); let t = card();
  assert.match(t, /Status: insufficient data/); assert.match(t, /Reasons: too few exposed; cell under 5/); assert.match(t, /First element: seen hidden <5/);
  assert.match(t, /Hidden: a group is under 5 patients, so no effect numbers/); assert.match(t, /Changed from the demo values: association\.min_exposed/);
  assert.ok(!/ 0 /.test(t.replace(/Run: 9/, '')), 'a hidden number is never shown as 0');
  click('sequence'); t = card();
  assert.match(t, /a then b 30/); assert.match(t, /b then a <5/); assert.match(t, /ratio: hidden/); assert.match(t, /p: hidden/); assert.match(t, /direction: a_first/);
});
test('C14b: a new run clears the card; the script keeps textContent only', async () => {
  const { p, click, card } = await withResult({ association: { items: [mk('dm2', 'ins', 0.01, { a: 30, b: 10, c: 10, d: 50 })] } });
  click('association'); assert.ok(card().length > 0);
  p.$('dc-run').on.click(); await p.tick2(); assert.strictEqual(card(), '');
  assert.ok(panel.includes('id="dc-evidence"') && !/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

// ---- Row C14e: drill-down ----
const JOB = { ok: true, j: { success: true, job_id: 'j1' } };
const goodX = () => ({ ...mk('dm2', 'ins', 0.001, { a: 30, b: 12, c: 10, d: 50 }), stats: { lift: 1.9 } });
test('C14e: "Show source records" posts the pair, kind and run settings, then lists resource type and reference as text with the cap', async () => {
  const reply = { ok: true, j: { success: true, kind: 'association', cap: 20, refs: [{ resource: 'Condition', source_ref: 'c1' }, { resource: 'Observation', source_ref: 'o2' }] } };
  const { p, click, card } = await withResult({ association: { items: [goodX()] } }, {}, (url) => (url === '/api/discover' ? JOB : reply));
  click('association');
  assert.match(card(), /Source records/);
  assert.strictEqual(p.sent.length, 1, 'nothing is read before the click');
  p.$('dc-rec-btn').on.click(); await p.tick2();
  const s = p.sent[1];
  assert.strictEqual(s.url, '/api/discover/records');
  assert.deepStrictEqual(s.body, { batch: 'demo', kind: 'association', pair: { a: { system: 'S', code: 'dm2' }, b: { system: 'S', code: 'ins' } }, params: { association: p.sent[0].body.params.association } });
  const t = card();
  assert.match(t, /Showing up to 20 record references \(2 shown\)/); assert.match(t, /Condition c1/); assert.match(t, /Observation o2/);
  assert.ok(!/patient|date|value/i.test(p.$('dc-rec-list').textContent));
});
test('C14e: a small cell shows no list and says why; an error and an empty answer are plain text', async () => {
  let reply = { ok: false, j: { success: false, code: 'SMALL_CELL', error: 'x' } };
  const { p, click } = await withResult({ association: { items: [goodX()] } }, {}, (url) => (url === '/api/discover' ? JOB : reply));
  click('association'); p.$('dc-rec-btn').on.click(); await p.tick2();
  assert.match(p.$('dc-rec-msg').textContent, /fewer than 5 patients/); assert.strictEqual(p.$('dc-rec-list').textContent.trim(), '');
  reply = { ok: false, j: { success: false, code: 'RECORDS_FAILED', error: 'Could not read the source records.' } }; p.$('dc-rec-btn').on.click(); await p.tick2();
  assert.match(p.$('dc-rec-msg').textContent, /Could not read the source records/);
  reply = { ok: true, j: { success: true, kind: 'association', cap: 20, refs: [] } }; p.$('dc-rec-btn').on.click(); await p.tick2();
  assert.match(p.$('dc-rec-msg').textContent, /No record references were found/);
});
test('C14e: temporal, rate and outlier leads have no button (counts only); a new run clears the card', async () => {
  const t = { anchor: { system: 'S', code: 'dm2' }, lab: { system: 'S', code: 'hba1c' }, q: null, status: 'needs investigation', table: { pairs: 30 } };
  const { p, click, card } = await withResult({ temporal: { items: [t] } });
  click('temporal');
  assert.match(card(), /This kind shows counts only, so it has no source records/);
  assert.ok(!p.sent.some((x) => x.url === '/api/discover/records'));
  assert.ok(/Show source records/.test(script) && !/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

// ---- Row D5b: draftOf builder ----
const { checkCandidate } = require('../registry');
async function drafts(results, extra = {}) {
  const { p, click } = await withResult(results, extra);
  return { p, of: (kind, key = 0, items) => p.window.discoverDraftOf(kind, items || results[kind].items.map((x) => ({ raw: x, label: 'L', status: x.status })) [key]) };
}
test('D5b: association, sequence, unexpected and rare candidates build a body the registry accepts', async () => {
  const assoc = { ...mk('dm2', 'ins', 0.001, { a: 30, b: '<5', c: 10, d: 50 }), stats: { support: 0.3, lift: 1.875, or_ci95: [5.59, 40.2], p: 7.4e-8 } };
  const seq = { ...mk('dm2', 'hba1c', 0.01, { a_then_b: 30, b_then_a: '<5' }), stats: { ordered: null, direction: 'a_first', p: null } };
  const un = { ...mk('dm2', 'ins', null, { a: 30, b: 12, c: 10, d: 50 }, 'needs investigation'), residual: 4 };
  const rare = { ...mk('hba1c', 'ins', null, { a: 6, b: 12, c: 10, d: 50 }, 'needs investigation') };
  const { p } = await drafts({ association: { items: [assoc] }, sequence: { items: [seq] }, anomaly: { unexpected: { items: [un] }, rare: { items: [rare] } } });
  // the page's run body holds only the kind chosen in withResult (association); give the others the demo blocks the page would send
  const body = { batch: 'demo', params: { association: DEMO_PARAMS.association, sequence: DEMO_PARAMS.sequence, unexpected: DEMO_PARAMS.unexpected, rare: DEMO_PARAMS.rare } };
  const run = { run_id: 9 }, J = (v) => (v === null ? v : JSON.parse(JSON.stringify(v))), of = (...args) => J(p.window.discoverDraftOf(...args));   // the page runs in another realm: compare plain copies
  const cand = (x, st) => ({ raw: x, label: 'dm2 with ins', status: st || x.status });
  const a = of('association', cand(assoc), run, body);
  assert.deepStrictEqual([a.kind, a.definition.kind, a.definition.a, a.evidence.stat_status, a.evidence.run_id], ['association', 'association', { system: 'S', code: 'dm2' }, 'supported', 9]);
  assert.deepStrictEqual(a.evidence.stats.counts, { a: 30, b: '<5', c: 10, d: 50 }); assert.deepStrictEqual(a.evidence.stats.effect.or_ci95, [5.59, 40.2]); assert.match(a.title, /^Associations: /);
  const s = of('sequence', cand(seq), run, body);
  assert.deepStrictEqual([s.kind, s.definition.window, s.definition.steps.length, s.evidence.stats.effect.p, s.evidence.stats.counts.b_then_a], ['sequence', 365, 2, null, '<5']);
  const u = of('unexpected', cand(un), run, body), r = of('rare', cand(rare), run, body);
  assert.deepStrictEqual([u.kind, u.definition.kind, u.definition.mode, r.kind, u.evidence.stat_status], ['unexpected', 'anomaly', 'pair', 'rare', 'needs investigation']);
  for (const d of [a, s, u, r]) { assert.ok(checkCandidate(JSON.parse(JSON.stringify(d)), 'avi').hash.length === 64); assert.ok(!('sample_refs' in d.evidence)); assert.deepStrictEqual(Object.keys(d).sort(), ['definition', 'evidence', 'kind', 'title']); }
  assert.ok(!/patient|PT-/i.test(JSON.stringify(a)));
});
test('D5b: temporal, rate and outlier give no body; a missing pair, kind block or sequence window gives none either; a run id that is not whole is left out', async () => {
  const { p } = await drafts({ association: { items: [mk('dm2', 'ins', 0.01, { a: 30, b: 10, c: 10, d: 50 })] } });
  const body = { batch: 'demo', params: { association: DEMO_PARAMS.association, sequence: { ...DEMO_PARAMS.sequence, window_days: 'x' }, temporal: {}, rate: {}, outlier: {} } };
  const c = { raw: mk('dm2', 'ins', 0.01, { a: 30, b: 10, c: 10, d: 50 }), label: 'L', status: 'supported' };
  for (const k of ['temporal', 'rate', 'outlier', 'sequence', 'rare']) assert.strictEqual(p.window.discoverDraftOf(k, c, { run_id: 9 }, body), null, k);
  assert.strictEqual(p.window.discoverDraftOf('association', { raw: { q: 0.1 }, label: 'L', status: 'x' }, { run_id: 9 }, body), null);
  assert.strictEqual('run_id' in p.window.discoverDraftOf('association', c, { run_id: 'abc' }, body).evidence, false);
  assert.strictEqual(p.window.discoverDraftOf('association', { ...c, raw: { ...c.raw, stats: null, rule: { table: { a: null, b: '<5', c: '<5', d: 50 } } } }, { run_id: 9 }, body).evidence.stats.effect.lift, undefined);
});

// ---- Row D5c: Save as Draft ----
const PAIRX = () => ({ ...mk('dm2', 'ins', 0.001, { a: 30, b: 12, c: 10, d: 50 }), stats: { lift: 1.9 } });
test('D5c: Save as Draft posts the built body to /api/patterns and says the new id and version; it cannot be saved twice', async () => {
  const saved = { ok: true, j: { success: true, pattern: { id: 'PAT-000007', version: 1, new_version: true } } };
  const { p, click, card } = await withResult({ association: { items: [PAIRX()] } }, {}, (url) => (url === '/api/discover' ? JOB : saved));
  click('association');
  assert.strictEqual(p.sent.length, 1, 'nothing is saved before the click');
  p.$('dc-save-btn').on.click(); p.$('dc-save-btn').on.click(); await p.tick2();
  const posts = p.sent.filter((x) => x.url === '/api/patterns');
  assert.strictEqual(posts.length, 1, 'one click, one save');
  assert.deepStrictEqual([posts[0].body.kind, posts[0].body.definition.kind, posts[0].body.evidence.stat_status, posts[0].body.evidence.run_id], ['association', 'association', 'supported', 9]);
  assert.match(card(), /Saved as Draft: PAT-000007, version 1\./);
  assert.strictEqual(p.$('dc-save-btn').disabled, true);
  click('association'); assert.match(card(), /Saved as Draft: PAT-000007/);   // opened again: it says so, the button stays off
  assert.strictEqual(p.$('dc-save-btn').disabled, true);
});
test('D5c: an error shows its plain text and the button works again; a kind with no definition has no button', async () => {
  let reply = { ok: false, j: { success: false, code: 'NO_USER', error: 'Saving needs a signed-in user.' } };
  const { p, click, card } = await withResult({ association: { items: [PAIRX()] } }, {}, (url) => (url === '/api/discover' ? JOB : reply));
  click('association'); p.$('dc-save-btn').on.click(); await p.tick2();
  assert.match(card(), /Saving needs a signed-in user\./); assert.strictEqual(p.$('dc-save-btn').disabled, false);
  reply = { ok: true, j: { success: true, pattern: { id: 'PAT-000008', version: 2, new_version: false } } };
  p.$('dc-save-btn').on.click(); await p.tick2();
  assert.match(card(), /PAT-000008, version 2 \(new evidence run on an existing version\)/);
  const t = { anchor: { system: 'S', code: 'dm2' }, lab: { system: 'S', code: 'hba1c' }, q: null, status: 'needs investigation', table: { pairs: 30 } };
  const w = await withResult({ temporal: { items: [t] } }); w.click('temporal');
  assert.match(w.card(), /cannot be saved as a Draft yet/); assert.ok(!w.p.sent.some((x) => x.url === '/api/patterns'));
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

// ---- Row D5d: Save all that pass ----
const withStatus = (a, b, q, t, status) => ({ ...mk(a, b, q, t), status, stats: { lift: 1.9 } });
test('D5d: only "supported" candidates are saved, one after another; failed and skipped are counted', async () => {
  const items = [withStatus('dm2', 'ins', 0.001, { a: 30, b: 12, c: 10, d: 50 }, 'supported'), withStatus('dm2', 'hba1c', 0.01, { a: 30, b: 12, c: 10, d: 50 }, 'weak'),
    withStatus('ins', 'hba1c', 0.002, { a: 30, b: 12, c: 10, d: 50 }, 'supported'), withStatus('ins', 'dm2', null, { a: '<5', b: 12, c: 10, d: 50 }, 'insufficient_data'), withStatus('hba1c', 'dm2', 0.003, { a: 30, b: 12, c: 10, d: 50 }, 'supported')];
  let n = 0;
  const { p, card } = await withResult({ association: { items } }, {}, (url, body) => (url === '/api/discover' ? JOB : (++n === 2 ? { ok: false, j: { success: false, code: 'INVALID', error: 'bad' } } : { ok: true, j: { success: true, pattern: { id: 'PAT-00000' + n, version: 1, new_version: true } } })));
  p.$('dc-save-all').on.click(); await p.tick2();
  const posts = p.sent.filter((x) => x.url === '/api/patterns');
  assert.strictEqual(posts.length, 3, 'three supported candidates, no weak or insufficient one');
  assert.ok(posts.every((x) => x.body.evidence.stat_status === 'supported'));
  assert.match(p.$('dc-save-all-msg').textContent, /Done\. Saved 2, failed 1, skipped 2\./);
  assert.strictEqual(p.$('dc-save-all').disabled, false);
  p.$('dc-save-all').on.click(); await p.tick2();   // the two saved ones are not saved again; the failed one is tried again
  assert.strictEqual(p.sent.filter((x) => x.url === '/api/patterns').length, 4);
});
test('D5d: a sign-in error stops the rest and says how many were not tried; nothing to save says so; the card of a saved candidate says saved', async () => {
  const sup = (a, b) => withStatus(a, b, 0.001, { a: 30, b: 12, c: 10, d: 50 }, 'supported');
  const { p, click, card } = await withResult({ association: { items: [sup('dm2', 'ins'), sup('dm2', 'hba1c'), sup('ins', 'hba1c')] } }, {}, (url) => (url === '/api/discover' ? JOB : { ok: false, j: { success: false, code: 'NO_USER', error: 'Saving needs a signed-in user.' } }));
  p.$('dc-save-all').on.click(); await p.tick2();
  assert.strictEqual(p.sent.filter((x) => x.url === '/api/patterns').length, 1);
  assert.match(p.$('dc-save-all-msg').textContent, /Saved 0, failed 1, skipped 0, not tried 2 \(stopped\)/);
  const w = await withResult({ association: { items: [withStatus('dm2', 'ins', 0.2, { a: 30, b: 12, c: 10, d: 50 }, 'weak')] } });
  w.p.$('dc-save-all').on.click(); await w.p.tick2();
  assert.match(w.p.$('dc-save-all-msg').textContent, /Nothing to save/); assert.ok(!w.p.sent.some((x) => x.url === '/api/patterns'));
  const ok = await withResult({ association: { items: [sup('dm2', 'ins')] } }, {}, (url) => (url === '/api/discover' ? JOB : { ok: true, j: { success: true, pattern: { id: 'PAT-000042', version: 1, new_version: true } } }));
  ok.p.$('dc-save-all').on.click(); await ok.p.tick2(); ok.click('association');
  assert.match(ok.card(), /Saved as Draft: PAT-000042/);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

test('progress inside a group: the partial a job reports is written into the run status as text (group, pairs checked of total); other partials are ignored', async () => {
  const p = page(); await p.tick2();
  p.choose('association'); await p.tick2(); p.$('dc-run').on.click(); await p.tick2();
  const on = p.watched[0].o.onPartial;
  on({ group: 'association', pairs_done: 1200, pairs_total: 5000 });
  assert.strictEqual(p.$('dc-run-status').textContent, 'Running as a job: association, 1200 of 5000 checked. You can cancel it.');
  on({ groups_done: 1, groups_total: 3 }); on({ group: '<b>x</b>', pairs_done: 'many', pairs_total: 3 });
  assert.match(p.$('dc-run-status').textContent, /1200 of 5000/);
});

// ---- Row O5d: Cascade kind ----
test('O5d: cascade kind has a name, demo values equal to DEMO_PARAMS, a mode select (demo mixed) and optional gaps', async () => {
  const p = page(); await p.tick2(); p.choose('cascade');
  assert.match(p.$('dc-box-cascade').children[0].textContent, /Cascade/);
  assert.deepStrictEqual([p.$('dc-p-cascade-mode').value, p.$('dc-p-cascade-min_gap_days').value, p.$('dc-p-cascade-max_gap_days').value], ['mixed', '', '']);
  assert.match(p.$('dc-banner').textContent, /^Demo values:/);
  p.$('dc-run').on.click(); await p.tick2();
  assert.deepStrictEqual(p.sent[0].body.params.cascade, DEMO_PARAMS.cascade);
  assert.deepStrictEqual([p.sent[0].body.kinds, p.sent[0].body.targets], [['cascade'], {}]);
});
test('O5d: a mode and gaps are sent and listed as changes; a bad gap blocks the run; the server reader accepts them', async () => {
  const { readRunParams } = require('../run');
  const p = page(); await p.tick2(); p.choose('cascade');
  p.type('dc-p-cascade-mode', 'conditions'); p.type('dc-p-cascade-min_gap_days', '1'); p.type('dc-p-cascade-max_gap_days', '30');
  assert.match(p.$('dc-banner').textContent, /^Changed from the demo values: cascade\.mode, cascade\.min_gap_days, cascade\.max_gap_days/);
  p.type('dc-p-cascade-max_gap_days', '0'); assert.match(p.$('dc-errors').textContent, /maximum gap must not be below/); assert.strictEqual(p.$('dc-run').disabled, true);
  p.type('dc-p-cascade-max_gap_days', 'x'); assert.match(p.$('dc-errors').textContent, /max gap days must be a whole number/);
  p.type('dc-p-cascade-max_gap_days', '30'); assert.strictEqual(p.$('dc-run').disabled, false);
  p.$('dc-run').on.click(); await p.tick2();
  const b = p.sent[0].body; assert.deepStrictEqual([b.params.cascade.mode, b.params.cascade.min_gap_days, b.params.cascade.max_gap_days], ['conditions', 1, 30]);
  assert.deepStrictEqual(readRunParams(b.kinds, b.params).changed.sort(), ['cascade.max_gap_days', 'cascade.min_gap_days', 'cascade.mode']);
});
test('O5d: code groups with the cascade kind alone are refused in the page; with another kind they are not', async () => {
  const p = page(); await p.tick2(); p.choose('cascade'); p.type('dc-scope', 'groups'); p.type('dc-groups', 'S|dm2\nS|ins');
  assert.match(p.$('dc-errors').textContent, /cascade has no pairs/); assert.strictEqual(p.$('dc-run').disabled, true);
  p.choose('association'); assert.ok(!/cascade has no pairs/.test(p.$('dc-errors').textContent)); assert.strictEqual(p.$('dc-run').disabled, false);
});
test('O5d: one summary line of counts for the cascade result (found, tested, supported); cleared by a new run; no line without a cascade group', async () => {
  const p = page(); await p.tick2(); p.choose('cascade'); p.$('dc-run').on.click(); await p.tick2();
  const items = [{ status: 'supported' }, { status: 'unsupported' }, { status: 'insufficient_data' }, { status: 'supported' }];
  p.watched[0].onDone({ state: 'done', result: { run_id: 3, n_tests: 3, results: { cascade: { mode: 'mixed', items, tests: 3, candidates: { cascades: 4 } } } } });
  assert.match(p.$('dc-cascade-line').textContent, /Cascades \(mode mixed\): 4 found, 3 tested, 2 supported/);
  p.$('dc-run').on.click(); await p.tick2(); assert.strictEqual(p.$('dc-cascade-line').textContent, '');
  p.watched[1].onDone({ state: 'done', result: { run_id: 4, n_tests: 0, results: {} } }); assert.strictEqual(p.$('dc-cascade-line').textContent, '');
});

// ---- Row O6f: Numeric kind ----
test('O6f: numeric has a name, demo values equal to DEMO_PARAMS, three pickers and two required units', async () => {
  const p = page(); await p.tick2(); p.choose('numeric');
  assert.match(p.$('dc-box-numeric').children[0].textContent, /Two labs that change together/);
  assert.strictEqual(p.$('dc-run').disabled, true); assert.match(p.$('dc-errors').textContent, /unit of each lab/);
  p.type('dc-p-numeric-unit_a', '%'); p.type('dc-p-numeric-unit_b', 'kg'); assert.strictEqual(p.$('dc-run').disabled, false);
  p.type('dc-t-numeric-anchor', '0'); p.type('dc-t-numeric-a', '1'); p.type('dc-t-numeric-b', '2');
  p.$('dc-run').on.click(); await p.tick2();
  const b = p.sent[0].body;
  assert.deepStrictEqual([b.kinds, b.params.numeric.unit_a, b.params.numeric.unit_b, b.params.numeric.min_pairs], [['numeric'], '%', 'kg', DEMO_PARAMS.numeric.min_pairs]);
  assert.deepStrictEqual(b.targets.numeric, [{ anchor: { system: 'S', code: 'dm2' }, a: { system: 'S', code: 'hba1c' }, b: { system: 'S', code: 'ins' } }]);
  assert.match(p.$('dc-banner').textContent, /^Demo values:/);
  assert.deepStrictEqual(require('../run').readRunParams(b.kinds, b.params).changed, []);
});
test('O6f: one summary line for the numeric result (tested, supported, units); cleared by a new run; none without a numeric group', async () => {
  const p = page(); await p.tick2(); p.choose('numeric'); p.type('dc-p-numeric-unit_a', '%'); p.type('dc-p-numeric-unit_b', 'kg'); p.$('dc-run').on.click(); await p.tick2();
  const items = [{ status: 'supported', unit_a: '%', unit_b: 'kg', anchor: { system: 'S', code: 'dm2' }, a: { system: 'S', code: 'hba1c' }, b: { system: 'S', code: 'ins' } }, { status: 'weak', unit_a: '%', unit_b: 'kg' }];
  p.watched[0].onDone({ state: 'done', result: { run_id: 3, n_tests: 2, results: { numeric: { items, tests: 2 } } } });
  assert.match(p.$('dc-numeric-line').textContent, /Numeric pairs \(units % and kg, never converted\): 2 tested, 1 supported/);
  p.$('dc-run').on.click(); await p.tick2(); assert.strictEqual(p.$('dc-numeric-line').textContent, '');
  p.watched[1].onDone({ state: 'done', result: { run_id: 4, n_tests: 0, results: {} } }); assert.strictEqual(p.$('dc-numeric-line').textContent, '');
});

// ---- Row R1: cascade evidence (denominators by outcome and the batch quality report) ----
const casc = (table, left, extra = {}) => ({ id: 3, pattern: ['S|dm2', 'S|ins'], length: 2, patients: 40, label: 'mined', rule: { ok: true, min_cell: 5 }, status: 'supported', reasons: [], table, left_out: left, q: 0.002,
  measures: { odds_ratio: 12.5, or_ci95: [4.1, 38], fisher_p: 3e-7, share_complete_exposed: 0.6, share_last_step_unexposed: 0.1 }, ...extra });
const LEFT = { not_followed_up: 8, alternative_order: 6, excluded: 9, unexposed_undated: 7 };
test('R1: cascades are a group of their own, named by their steps; a click shows the outcome denominators, what was left out and the total', async () => {
  MISS_ASKED.length = 0; MISS_FAIL = false;
  const { click, card, p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)] } });
  assert.match(p.$('dc-c-cascade').children[0].textContent, /Cascades \(1\)/); assert.match(p.$('dc-c-cascade').textContent, /Diabetes \(dm2\) then Insulin \(ins\)/);
  click('cascade'); await p.tick2();
  const t = card();
  assert.match(t, /Evidence: Diabetes \(dm2\) then Insulin \(ins\)/); assert.match(t, /Denominators by outcome/);
  assert.match(t, /Step 1 recorded and the last step followed in the window 30/); assert.match(t, /Step 1 recorded, followed up long enough, last step not recorded in time 20/);
  assert.match(t, /No step 1, last step recorded 10/); assert.match(t, /No step 1, last step not recorded 50/);
  assert.match(t, /Left out: not followed up long enough 8/); assert.match(t, /Left out: steps seen in another order 6/); assert.match(t, /Left out: outside the cohort or dates unusable 9/); assert.match(t, /Left out: last step only undated 7/);
  assert.match(t, /Patients accounted for: 140\./);   // 30 + 20 + 10 + 50 + 8 + 6 + 9 + 7
  assert.ok(!/First element/.test(t), 'a cascade table is not read as a pair table');
  assert.match(t, /odds ratio: 12\.5/); assert.match(t, /or ci95: 4\.1 to 38/); assert.match(t, /fisher p: 3\.00e-7/); assert.match(t, /share complete exposed: 0\.6/); assert.match(t, /q: 0\.002/);
});
test('R1: a hidden number stays <5 and no total is shown, since a total would give it away', async () => {
  const { click, card, p } = await withResult({ cascade: { items: [casc({ a: 30, b: '<5', c: 10, d: 50 }, { ...LEFT, excluded: '<5' }, { measures: null, q: null })] } });
  click('cascade'); await p.tick2();
  const t = card();
  assert.match(t, /followed up long enough, last step not recorded in time <5/); assert.match(t, /outside the cohort or dates unusable <5/);
  assert.match(t, /No total is shown: a group is under 5 patients/); assert.ok(!/Patients accounted for/.test(t));
  assert.match(t, /Hidden: a group is under 5 patients, so no effect numbers are shown\./);
});
test('R1: the quality report is the batch missingness of the run (the batch the run used), with the missing-is-not-negative note; a failed read says so', async () => {
  MISS_ASKED.length = 0; MISS_FAIL = false;
  const a = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)] } });
  a.p.$('dc-batch').value = 'other';   // changed after the run: the run's batch still counts
  a.click('cascade'); await a.p.tick2();
  assert.deepStrictEqual(MISS_ASKED, ['demo']);
  const t = a.card();
  assert.match(t, /Data quality of this batch/); assert.match(t, /Condition 120 7 0 0 0/); assert.match(t, /Observation 300 12 <5 280 9/);
  assert.match(t, /Missing records are not proof that something did not happen/);
  assert.ok(!/cause[sd]? by|because|leads to|drives|results in/i.test(t.replace('never shows a cause', '')), 'no cause wording');
  MISS_FAIL = true;
  const b = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)] } });
  b.click('cascade'); await b.p.tick2();
  assert.match(b.card(), /The batch report could not be read\./); MISS_FAIL = false;
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

// ---- Row R2b: the cascade graph (SVG drawing and its text list) ----
const gn = (id, parent, keys, patients) => ({ id, parent, pattern: keys.map((k) => 'S|' + k), length: keys.length, patients, children: [], branching: false });
const GTREE = { nodes: [gn(1, null, ['dm2'], 100), gn(2, 1, ['dm2', 'ins'], 60), gn(3, 1, ['dm2', 'hba1c'], 20), gn(4, 2, ['dm2', 'ins', 'hba1c'], 30)], roots: [1], cascades: [2, 3, 4] };
const walk = (n) => [n, ...n.children.flatMap(walk)];
const gparts = (p) => { const all = walk(p.$('dc-graph')); return { svg: all.find((n) => n.tag === 'svg'), circles: all.filter((n) => n.tag === 'circle'), lines: all.filter((n) => n.tag === 'line'), li: all.filter((n) => n.tag === 'li').map((n) => n.textContent.replace(/\s+/g, ' ')), all }; };
test('R2b: the graph is an SVG with role img and a label; node size follows patients, edge width follows strength, arrowhead on every edge', async () => {
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  const g = gparts(p);
  assert.strictEqual(g.svg.attrs.role, 'img'); assert.match(g.svg.attrs['aria-label'], /4 patterns in 3 layers of steps, 3 links/);
  const r = g.circles.map((c) => Number(c.attrs.r)); assert.strictEqual(r.length, 4);
  assert.ok(r[0] > r[1] && r[1] > r[3] && r[3] > r[2], 'size follows patients: 100 > 60 > 30 > 20');   // order of nodes: 1, 2, 3, 4 by layer then row, so 1 (100), 2 (60), 3 (20), 4 (30)
});
test('R2b: edge width follows strength (60%, 20%, 50%); every edge has an arrowhead and a title', async () => {
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  const g = gparts(p), w = g.lines.map((l) => Number(l.attrs['stroke-width']));
  assert.strictEqual(w.length, 3);
  assert.ok(Math.abs(w[0] - (1 + 7 * 0.6)) < 1e-9 && Math.abs(w[1] - (1 + 7 * 0.2)) < 1e-9 && Math.abs(w[2] - (1 + 7 * 0.5)) < 1e-9, w.join());
  g.lines.forEach((l) => { assert.match(l.attrs['marker-end'], /dc-arrow/); assert.strictEqual(l.attrs['stroke-dasharray'], 'none'); assert.ok(l.children.some((c) => c.tag === 'title')); });
});
test('R2b: the text alternative has one line per edge, with the counts by hand, and names from the dictionary', async () => {
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  const g = gparts(p);
  assert.deepStrictEqual(g.li, [
    'Diabetes (dm2) goes on to Insulin (ins): 60 of 100 patients (60%).',
    'Diabetes (dm2) goes on to HbA1c (hba1c): 20 of 100 patients (20%).',
    'Diabetes (dm2) then Insulin (ins) goes on to HbA1c (hba1c): 30 of 60 patients (50%).']);
  const t = p.$('dc-graph').textContent.replace(/\s+/g, ' ');
  assert.match(t, /No number is hidden in this graph\./); assert.match(t, /never a cause/); assert.ok(!/cause[sd]? by|because|leads to|drives/i.test(t.replace('never a cause', '')));
});
test('R2b: a hidden number is drawn at the smallest size and width, dashed, and said so; no share and no zero is invented', async () => {
  const tree = { nodes: [gn(1, null, ['dm2'], 100), gn(2, 1, ['dm2', 'ins'], '<5'), gn(3, 1, ['dm2', 'hba1c'], null), gn(4, 2, ['dm2', 'ins', 'hba1c'], 8)] };
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  const g = gparts(p);
  assert.deepStrictEqual(g.circles.map((c) => Number(c.attrs.r)).slice(1, 3), [8, 8]);     // the two hidden nodes (smallest size)
  assert.deepStrictEqual(g.lines.map((l) => [Number(l.attrs['stroke-width']), l.attrs['stroke-dasharray']]), [[1, '4 3'], [1, '4 3'], [1, '4 3']]);
  assert.strictEqual(g.li.length, 3); g.li.forEach((x) => { assert.match(x, /patients hidden \(a group is under 5\), so the share is not shown\./); assert.ok(!/\d+%|\b0 of|of 0/.test(x)); });
  const t = p.$('dc-graph').textContent.replace(/\s+/g, ' ');
  assert.match(t, /Counts under 5 patients are hidden\. A hidden pattern is drawn at the smallest size/);
  assert.ok(g.circles.some((c) => c.children.some((k) => /patients hidden \(under 5\)/.test(k.textContent))));
});
test('R2b: no tree, no graph; a new run clears it; a tree with no edge says so; nothing is written as markup', async () => {
  const none = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)] } });
  assert.strictEqual(none.p.$('dc-graph').textContent, ''); assert.strictEqual(gparts(none.p).svg, undefined);
  const one = await withResult({ cascade: { items: [], tree: { nodes: [gn(1, null, ['dm2'], 100)] } } });
  assert.deepStrictEqual(gparts(one.p).li, ['No pattern in this run has a longer pattern after it.']);
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  assert.ok(gparts(p).svg); p.$('dc-run').on.click(); await p.tick2(); assert.strictEqual(p.$('dc-graph').textContent, '');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

// ---- Row R2c: click or Enter on a node or an edge shows its figures beside the graph ----
const detailText = (p) => p.$('dc-graph-detail').textContent.replace(/\s+/g, ' ');
const shapeOf = (p, tag, i) => gparts(p).all.filter((n) => n.tag === tag)[i];
test('R2c: every circle and line is keyboard reachable (tabindex 0, role button, a label); the detail area is a live region that starts with a hint', async () => {
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  const g = gparts(p);
  [...g.circles, ...g.lines].forEach((n) => { assert.strictEqual(n.attrs.tabindex, '0'); assert.strictEqual(n.attrs.role, 'button'); assert.match(n.attrs['aria-label'], /Press Enter/); assert.ok(n.on.click && n.on.keydown); });
  const d = p.$('dc-graph-detail'); assert.strictEqual(d.attrs['aria-live'], 'polite'); assert.strictEqual(d.attrs.role, 'region');
  assert.match(detailText(p), /Click a circle or a line, or focus it and press Enter/);
});
test('R2c: a click on a tested node shows patients, share of the parent, status, q and the table (by hand: 60 of 100 = 60%)', async () => {
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  const node2 = shapeOf(p, 'circle', 1);   // pattern dm2 then ins, patients 60
  node2.on.click();
  const t = detailText(p);
  assert.match(t, /Diabetes \(dm2\) then Insulin \(ins\)/); assert.match(t, /Patients: 60/); assert.match(t, /Share of the parent pattern: 60 of 100 patients \(60%\)/);
  assert.match(t, /Test status: supported/); assert.match(t, /q \(adjusted p\): 0\.002/);
  assert.match(t, /Step 1 recorded and the last step followed in the window 30/); assert.match(t, /No step 1, last step not recorded 50/);
  assert.match(t, /never a cause/); assert.strictEqual(node2.attrs['aria-current'], 'true');
});
test('R2c: Enter and Space on an edge show its figures; Tab-only keys do nothing; the chosen mark moves', async () => {
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  const e = shapeOf(p, 'line', 0), e2 = shapeOf(p, 'line', 2); let prevented = 0;
  e.on.keydown({ key: 'Tab', preventDefault() { prevented++; } }); assert.match(detailText(p), /Click a circle/);
  e.on.keydown({ key: 'Enter', preventDefault() { prevented++; } });
  let t = detailText(p); assert.match(t, /goes on to Insulin \(ins\)/); assert.match(t, /Patients in the first pattern: 100/); assert.match(t, /Patients who go on: 60/); assert.match(t, /Share: 60%/); assert.match(t, /Test status: supported/);
  e2.on.keydown({ key: ' ', preventDefault() { prevented++; } });
  t = detailText(p); assert.match(t, /Patients in the first pattern: 60/); assert.match(t, /Share: 50%/); assert.match(t, /no test result in this run/);
  assert.strictEqual(prevented, 2); assert.strictEqual(e2.attrs['aria-current'], 'true'); assert.notStrictEqual(e.attrs['aria-current'], 'true');
});
test('R2c: a node with no test result says so; a root has no parent share', async () => {
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  shapeOf(p, 'circle', 0).on.click();
  let t = detailText(p); assert.match(t, /Patients: 100/); assert.match(t, /Share of the parent pattern: none/); assert.match(t, /no test result in this run/); assert.ok(!/Test status/.test(t));
  shapeOf(p, 'circle', 2).on.click(); assert.match(detailText(p), /Patients: 20/);
});
test('R2c: hidden stays hidden in the detail: no number, no share, no zero is made up', async () => {
  const tree = { nodes: [gn(1, null, ['dm2'], 100), gn(2, 1, ['dm2', 'ins'], '<5'), gn(3, 1, ['dm2', 'hba1c'], null)] };
  const hid = casc({ a: '<5', b: 20, c: 10, d: 50 }, LEFT, { pattern: ['S|dm2', 'S|ins'] });
  const { p } = await withResult({ cascade: { items: [hid], tree } });
  p.$('dc-g-all').on.click();   // R2d: the first layer is open by default; Expand all shows the whole tree as before
  shapeOf(p, 'circle', 1).on.click();
  let t = detailText(p); assert.match(t, /Patients: hidden \(under 5\)/); assert.match(t, /Share of the parent pattern: hidden \(a group is under 5\)/); assert.match(t, /Step 1 recorded and the last step followed in the window <5/);
  assert.ok(!/\d+%|\b0 of|of 0/.test(t));
  shapeOf(p, 'line', 1).on.keydown({ key: 'Enter' });
  t = detailText(p); assert.match(t, /Patients who go on: hidden \(under 5\)/); assert.match(t, /Share: hidden/); assert.ok(!/\d+%/.test(t));
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

// ---- Row R2d: filters (minimum patients, most steps), the fixed window, expand and collapse ----
const gtext = (p, id) => p.$(id).textContent.replace(/\s+/g, ' ');
const gl = (p) => gparts(p).li;
const FIG = () => ({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree: GTREE } });
const withCascade = (r) => withResult(r, {}, undefined, ['cascade']);
test('R2d: by default the first layer is open (its patterns and the ones after them show); the count and the list follow; the window is shown and is not a filter', async () => {
  const { p } = await withCascade(FIG());
  const none = await withResult(FIG()); assert.strictEqual(gtext(none.p, 'dc-g-window'), 'Window of this run: not recorded.');
  const g = gparts(p);
  assert.strictEqual(g.circles.length, 3); assert.strictEqual(g.lines.length, 2);
  assert.match(g.svg.attrs['aria-label'], /3 patterns in 2 layers of steps, 2 links/);
  assert.strictEqual(gtext(p, 'dc-g-count'), 'Showing 3 of 4 patterns and 2 of 3 links. 1 is not shown (filtered out, or inside a collapsed pattern).');
  assert.deepStrictEqual(g.li, ['Diabetes (dm2) goes on to Insulin (ins): 60 of 100 patients (60%).', 'Diabetes (dm2) goes on to HbA1c (hba1c): 20 of 100 patients (20%).']);
  assert.match(gtext(p, 'dc-g-window'), /^Window of this run: \d+ days.*fixed by the run, not a filter/);
  assert.strictEqual(p.$('dc-g-count').attrs['aria-live'], 'polite'); assert.strictEqual(p.$('dc-g-window').on.click, undefined);
  assert.match(g.all.filter((n) => n.tag === 'text').map((n) => n.textContent).join('|'), /Insulin \(ins\) \(\+1\)/);   // a collapsed pattern says how many follow it
});
test('R2d: the figures of a pattern have Expand or Collapse; it adds or removes only the patterns after it, in the picture, the list and the label', async () => {
  const { p } = await withResult(FIG());
  shapeOf(p, 'circle', 1).on.click();   // dm2 then ins, one pattern follows it
  let tg = p.$('dc-g-toggle'); assert.match(tg.textContent, /^Expand: show the 1 pattern that follows it$/); assert.strictEqual(tg.attrs['aria-expanded'], 'false');
  tg.on.click();
  assert.strictEqual(gparts(p).circles.length, 4); assert.strictEqual(gparts(p).lines.length, 3); assert.strictEqual(gl(p).length, 3);
  assert.match(gparts(p).svg.attrs['aria-label'], /4 patterns in 3 layers of steps, 3 links/);
  assert.strictEqual(gtext(p, 'dc-g-count'), 'Showing 4 of 4 patterns and 3 of 3 links.');
  tg = p.$('dc-g-toggle'); assert.match(tg.textContent, /^Collapse: hide the 1 pattern that follows it$/); assert.strictEqual(tg.attrs['aria-expanded'], 'true');
  assert.match(detailText(p), /Diabetes \(dm2\) then Insulin \(ins\)/);   // the figures stay on the same pattern
  tg.on.click(); assert.strictEqual(gparts(p).circles.length, 3); assert.strictEqual(gl(p).length, 2);
  shapeOf(p, 'circle', 2).on.click();   // nothing follows dm2 then hba1c: no button
  assert.ok(!/Expand:|Collapse:/.test(detailText(p)));
});
test('R2d: Expand all and Collapse to first layer', async () => {
  const { p } = await withResult(FIG());
  p.$('dc-g-all').on.click(); assert.strictEqual(gparts(p).circles.length, 4);
  p.$('dc-g-first').on.click(); assert.strictEqual(gparts(p).circles.length, 3); assert.match(gtext(p, 'dc-g-count'), /^Showing 3 of 4/);
});
test('R2d: the minimum number of patients drops smaller patterns and the links to them; the list and label follow', async () => {
  const { p } = await withResult(FIG());
  p.$('dc-g-all').on.click(); p.type('dc-g-min', '25');   // 100, 60 and 30 stay; 20 goes
  const g = gparts(p);
  assert.strictEqual(g.circles.length, 3); assert.strictEqual(g.lines.length, 2);
  assert.deepStrictEqual(g.li, ['Diabetes (dm2) goes on to Insulin (ins): 60 of 100 patients (60%).', 'Diabetes (dm2) then Insulin (ins) goes on to HbA1c (hba1c): 30 of 60 patients (50%).']);
  assert.match(gtext(p, 'dc-g-count'), /^Showing 3 of 4 patterns and 2 of 3 links\. 1 is not shown/);
  p.type('dc-g-min', '101'); assert.strictEqual(gparts(p).circles.length, 0); assert.deepStrictEqual(gl(p), ['No pattern passes the filters.']); assert.match(gparts(p).svg.attrs['aria-label'], /0 patterns in 0 layers/);
  for (const bad of ['', '-5', 'abc']) { p.type('dc-g-min', bad); assert.strictEqual(gparts(p).circles.length, 4, bad); }   // a bad value is no filter
});
test('R2d: a hidden count is kept only while the minimum is 0; it is never counted as a number', async () => {
  const tree = { nodes: [gn(1, null, ['dm2'], 100), gn(2, 1, ['dm2', 'ins'], '<5'), gn(3, 1, ['dm2', 'hba1c'], 20)] };
  const { p } = await withResult({ cascade: { items: [casc({ a: 30, b: 20, c: 10, d: 50 }, LEFT)], tree } });
  assert.strictEqual(gparts(p).circles.length, 3);
  p.type('dc-g-min', '1'); assert.strictEqual(gparts(p).circles.length, 2); assert.ok(!gl(p).join(' ').includes('hidden'));
  p.type('dc-g-min', '0'); assert.strictEqual(gparts(p).circles.length, 3);
});
test('R2d: the largest number of steps cuts deeper patterns even after Expand all; the choices run from 1 to the deepest layer', async () => {
  const { p } = await withResult(FIG());
  const sel = p.$('dc-g-steps'); assert.deepStrictEqual(sel.children.map((o) => o.value), ['1', '2', '3']); assert.strictEqual(sel.value, '3'); assert.match(sel.children[2].textContent, /all/);
  p.$('dc-g-all').on.click(); sel.value = '2'; sel.on.change();
  assert.strictEqual(gparts(p).circles.length, 3); assert.match(gparts(p).svg.attrs['aria-label'], /3 patterns in 2 layers/);
  sel.value = '1'; sel.on.change(); assert.strictEqual(gparts(p).circles.length, 1); assert.deepStrictEqual(gl(p), ['No pattern in this run has a longer pattern after it.']);
  sel.value = '3'; sel.on.change(); assert.strictEqual(gparts(p).circles.length, 4);
});
test('R2d: a selected pattern that a filter removes clears the figures; one that stays keeps them; the window line does not change', async () => {
  const { p } = await withResult(FIG());
  const before = gtext(p, 'dc-g-window');
  shapeOf(p, 'circle', 2).on.click(); assert.match(detailText(p), /Patients: 20/);   // dm2 then hba1c, 20 patients
  p.type('dc-g-min', '10'); assert.match(detailText(p), /Patients: 20/); assert.strictEqual(shapeOf(p, 'circle', 2).attrs['aria-current'], 'true');
  p.type('dc-g-min', '30'); assert.match(detailText(p), /Click a circle or a line/);
  assert.strictEqual(gtext(p, 'dc-g-window'), before);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});

// Example runs: made from the batch's own elements and lab units.
const exBlock = html.slice(html.indexOf('/* BEGIN:discover-examples */'), html.indexOf('/* END:discover-examples */'));
const discoverExamples = vm.runInNewContext(`(function () {\n${exBlock}\nreturn discoverExamples; })()`);
const plain = (x) => JSON.parse(JSON.stringify(x));
const BIG = [
  { resource: 'Condition', system: 'S', code: 'dm2', display: 'Diabetes', patients: 400 },
  { resource: 'Condition', system: 'S', code: 'htn', display: 'Hypertension', patients: 300 },
  { resource: 'Condition', system: 'S', code: 'ckd', display: 'CKD', patients: 120 },
  { resource: 'Observation', system: 'L', code: 'hba1c', display: 'HbA1c', patients: 390 },
  { resource: 'Observation', system: 'L', code: 'egfr', display: 'eGFR', patients: 250 },
  { resource: 'MedicationRequest', system: 'S', code: 'ins', display: 'Insulin', patients: 90 }];
const LABS = [{ system: 'L', code: 'hba1c', units: [{ unit: '%', n: 900 }] }, { system: 'L', code: 'egfr', units: [{ unit: 'mL/min', n: '<5' }, { unit: 'mL/min/1.73m2', n: 700 }] }];

test('discoverExamples: seven examples from a full batch; every target and unit comes from the batch', () => {
  const ex = plain(discoverExamples(BIG, LABS)), by = Object.fromEntries(ex.map((e) => [e.id, e]));
  assert.deepStrictEqual(ex.map((e) => e.id), ['association', 'sequence', 'surprises', 'cascade', 'temporal', 'rate', 'numeric']);
  assert.strictEqual(by.association.params.association.min_exposed, 20);                // 5% of 400 is 20
  assert.deepStrictEqual(by.cascade.params.cascade, { min_patients: 20, mode: 'conditions' });
  assert.deepStrictEqual(by.temporal.targets.temporal, { anchor: { system: 'S', code: 'dm2' }, lab: { system: 'L', code: 'hba1c' } });
  assert.strictEqual(by.temporal.params.temporal.unit, '%');
  assert.strictEqual(by.numeric.params.numeric.unit_b, 'mL/min/1.73m2');                // the unit with a count of 5 or more, never "<5"
  assert.notDeepStrictEqual(by.rate.targets.rate.anchor, by.rate.targets.rate.event);
  for (const e of ex) for (const k of e.kinds) assert.ok(Object.keys(DEMO_PARAMS).includes(k), k);
});

const MANY = BIG.concat([{ resource: 'Condition', system: 'S', code: 'asthma', display: 'Asthma', patients: 200 }, { resource: 'Observation', system: 'L', code: 'ldl', display: 'LDL', patients: 180 }]);
const MANY_LABS = LABS.concat([{ system: 'L', code: 'ldl', units: [{ unit: 'mg/dL', n: 500 }] }]);
test('discoverExamples: without a random source the list is always the same; with one the anchor, lab and event change, and the last choice is avoided', () => {
  const first = plain(discoverExamples(MANY, MANY_LABS)), again = plain(discoverExamples(MANY, MANY_LABS));
  assert.deepStrictEqual(first, again);                                              // deterministic by default
  const sigs = (ex) => Object.fromEntries(ex.filter((e) => e.sig).map((e) => [e.id, e.sig]));
  const seen = new Set(), pickAt = (v) => () => v;
  for (const v of [0, 0.34, 0.67, 0.99]) { const ex = plain(discoverExamples(MANY, MANY_LABS, { rand: pickAt(v) })); seen.add(JSON.stringify(sigs(ex))); for (const e of ex) for (const k of e.kinds) assert.ok(Object.keys(DEMO_PARAMS).includes(k), k); }
  assert.ok(seen.size > 1, 'different random values give different choices');
  let n = 0; const rand = () => (n++ % 2 === 0 ? 0 : 0.99), avoid = sigs(plain(discoverExamples(MANY, MANY_LABS, { rand: () => 0 })));
  const next = sigs(plain(discoverExamples(MANY, MANY_LABS, { rand, avoid })));
  for (const id of Object.keys(avoid)) assert.notStrictEqual(next[id], avoid[id], id);
  const ex = plain(discoverExamples(MANY, MANY_LABS, { rand: () => 0.99 })), num = ex.find((e) => e.id === 'numeric'), rate = ex.find((e) => e.id === 'rate');
  assert.notStrictEqual(num.targets.numeric.a.code, num.targets.numeric.b.code);     // two different labs
  assert.notStrictEqual(rate.targets.rate.anchor.code, rate.targets.rate.event.code);
});

test('discoverExamples: a small batch gets a size of 5 (never lower); no labs or no events leaves those examples out', () => {
  const small = [{ resource: 'Condition', system: 'S', code: 'a', display: 'A', patients: 30 }, { resource: 'Condition', system: 'S', code: 'b', patients: 12 }];
  const ex = plain(discoverExamples(small, []));
  assert.deepStrictEqual(ex.map((e) => e.id), ['association', 'sequence', 'surprises', 'cascade', 'rate']);   // no lab: no temporal, no numeric
  assert.strictEqual(ex[0].params.association.min_exposed, 5);
  assert.strictEqual(ex.find((e) => e.id === 'cascade').params.cascade.mode, 'mixed');                        // fewer than 3 conditions
  assert.deepStrictEqual(plain(discoverExamples([], [])).map((e) => e.id), ['association', 'sequence', 'surprises', 'cascade']);
  assert.strictEqual(discoverExamples([], [])[0].params.association.min_exposed, 20);                         // nothing to scale from: the demo value
});

test('example runs: each example is drawn; Run this example sets kinds, numbers and targets, and posts that run', async () => {
  const p = page({ dict: BIG, labs: LABS }); await p.tick2();
  for (const id of ['dc-ex-status', 'dc-ex-list']) assert.ok(panel.includes(`id="${id}"`), id);
  const list = p.$('dc-ex-list').children;
  assert.strictEqual(list.length, 7);
  assert.strictEqual(list[0].children[2].textContent, 'Run this example');
  list[4].children[2].on.click(); await p.tick2();                                       // temporal
  const body = p.sent[0].body;
  assert.strictEqual(p.sent[0].url, '/api/discover');
  assert.deepStrictEqual(body.kinds, ['temporal']);
  assert.deepStrictEqual([body.params.temporal.unit, body.params.temporal.min_pairs, body.params.temporal.window_days], ['%', 20, 365]);
  assert.deepStrictEqual(plain(body.targets.temporal), [{ anchor: { system: 'S', code: 'dm2' }, lab: { system: 'L', code: 'hba1c' } }]);
  assert.strictEqual(p.watched.length, 1);
});

test('example runs: a second example while a run is in progress does not start another; with no labs endpoint the plain examples still show', async () => {
  const p = page({ dict: BIG, labs: LABS }); await p.tick2();
  p.$('dc-ex-list').children[0].children[2].on.click(); await p.tick2();
  p.$('dc-ex-list').children[1].children[2].on.click(); await p.tick2();
  assert.strictEqual(p.sent.length, 1);
  assert.match(p.$('dc-ex-status').textContent, /run is in progress/);
  const q = page(); await q.tick2();                                                     // the stand-in has no labs() here
  assert.deepStrictEqual(q.$('dc-ex-list').children.length, 4);
});

test('every example makes a request the server accepts (readRunParams and readTargets), shaped as the page sends it', () => {
  const { readRunParams } = require('../run');
  const { readTargets } = require('../discover-routes');
  for (const ex of plain(discoverExamples(BIG, LABS))) {
    const params = {};
    for (const k of ex.kinds) params[k] = { ...DEMO_PARAMS[k], ...ex.params[k] };        // the page sends every field of a kind, demo value unless set
    const targets = {};
    for (const k of Object.keys(ex.targets)) targets[k] = [ex.targets[k]];                // the page sends a list of one
    const r = readRunParams(ex.kinds, params);
    assert.deepStrictEqual(r.kinds, ex.kinds, ex.id);
    readTargets(ex.kinds, targets, r.params);
  }
});

test('Try other examples (Discover): off until examples are drawn; a press draws a new set for the same batch', async () => {
  assert.ok(panel.includes('id="dc-ex-again"'));
  const p = page({ dict: MANY, labs: MANY_LABS }); await p.tick2();
  assert.strictEqual(p.$('dc-ex-again').disabled, false);
  const before = p.$('dc-ex-list').children.map((c) => c.textContent);
  assert.ok(before.length >= 4);
  const real = Math.random; let calls = 0; Math.random = () => (calls++ % 2 ? 0.99 : 0.5);
  try { p.$('dc-ex-again').on.click(); await p.tick2(); } finally { Math.random = real; }
  const after = p.$('dc-ex-list').children.map((c) => c.textContent);
  assert.strictEqual(after.length, before.length);
  assert.notDeepStrictEqual(after, before, 'the examples that name an event or a lab changed');
  assert.strictEqual(p.$('dc-ex-again').disabled, false);
});

// ---- Show all case ids (owner ask): the patients who have all the elements of the lead, from /api/elements/cases ----
const RES = [{ resource: 'Condition', system: 'S', code: 'dm2', display: 'Diabetes' }, { resource: 'MedicationRequest', system: 'S', code: 'ins', display: 'Insulin' }, { resource: 'Observation', system: 'S', code: 'hba1c', display: 'HbA1c' }];
async function caseCard(results, pages) {
  const asked = [];
  const start = (url) => {
    if (url.startsWith('/api/elements/cases?')) { asked.push(url); const r = pages.shift(); return r.err ? { ok: false, j: { success: false, error: r.err } } : { ok: true, j: { success: true, ...r } }; }
    return { ok: true, j: { success: true, job_id: 'j1' } };
  };
  const p = page({ start, dict: RES }); await p.tick2(); p.choose('association'); await p.tick2(); p.$('dc-run').on.click(); await p.tick2();
  p.watched[0].onDone({ state: 'done', result: { run_id: 9, n_tests: 1, demo_values: true, changed: [], results } });
  return { p, asked, click: (key) => { p.$('dc-c-' + key).children[1].children[0].children[0].on.click(); } };
}
test('Show all case ids: asks for the patients with all of the lead\'s elements (resource found from the dictionary), 500 a page, and Load more continues', async () => {
  const { p, asked, click } = await caseCard({ association: { items: [mk('dm2', 'ins', 0.001, { a: 30, b: 5, c: 10, d: 50 })] } }, [{ cases: ['c1', 'c2'], has_more: true }, { cases: ['c3'], has_more: false }]);
  click('association'); await p.tick2();
  assert.match(p.$('dc-rec').textContent, /Source records/); assert.ok(p.$('dc-cases-btn'), 'the button is in the evidence card');
  assert.match(p.$('dc-evidence').textContent, /Lists the patients who have all 2 of this lead's elements, in any order and at any time/);
  p.$('dc-cases-btn').on.click(); await p.tick2();
  const u = new URL('http://x' + asked[0]);
  assert.deepStrictEqual([u.searchParams.get('batch'), u.searchParams.get('match'), u.searchParams.get('limit'), u.searchParams.get('offset')], ['demo', 'all', '500', '0']);
  assert.deepStrictEqual(JSON.parse(u.searchParams.get('elements')), [{ resource: 'Condition', system: 'S', code: 'dm2' }, { resource: 'MedicationRequest', system: 'S', code: 'ins' }]);
  assert.deepStrictEqual(p.$('dc-cases-list').children.map((c) => c.textContent), ['c1', 'c2']);
  assert.strictEqual(p.$('dc-cases-msg').textContent, '2 case ids shown (more available).'); assert.strictEqual(p.$('dc-cases-more').hidden, false);
  p.$('dc-cases-more').on.click(); await p.tick2();
  assert.strictEqual(new URL('http://x' + asked[1]).searchParams.get('offset'), '2');
  assert.deepStrictEqual(p.$('dc-cases-list').children.map((c) => c.textContent), ['c1', 'c2', 'c3']);
  assert.strictEqual(p.$('dc-cases-msg').textContent, '3 case ids shown (all of them).'); assert.strictEqual(p.$('dc-cases-more').hidden, true);
});
test('Show all case ids: a cascade uses every step; an empty answer and an error are said in words', async () => {
  const cascadeItem = { id: 1, pattern: ['S|dm2', 'S|ins', 'S|hba1c'], length: 3, patients: 40, rule: { ok: true }, status: 'supported', reasons: [], table: { a: 30, b: 5, c: 5, d: 50 }, left_out: {}, q: 0.01, measures: null };
  const a = await caseCard({ cascade: { items: [cascadeItem] } }, [{ cases: [], has_more: false }]);
  a.click('cascade'); await a.p.tick2(); a.p.$('dc-cases-btn').on.click(); await a.p.tick2();
  assert.deepStrictEqual(JSON.parse(new URL('http://x' + a.asked[0]).searchParams.get('elements')).map((e) => e.code), ['dm2', 'ins', 'hba1c']);
  assert.strictEqual(a.p.$('dc-cases-msg').textContent, 'No patient has all of these elements.');
  const b = await caseCard({ association: { items: [mk('dm2', 'ins', 0.001, { a: 30, b: 5, c: 10, d: 50 })] } }, [{ err: 'Sign in again.' }]);
  b.click('association'); await b.p.tick2(); b.p.$('dc-cases-btn').on.click(); await b.p.tick2();
  assert.strictEqual(b.p.$('dc-cases-msg').textContent, 'Sign in again.'); assert.strictEqual(b.p.$('dc-cases-btn').disabled, false);
});
test('Show all case ids: a lead with an element that is not in the batch element list gets no button, and says why', async () => {
  const { p, asked, click } = await caseCard({ association: { items: [mk('dm2', 'unknown_code', 0.001, { a: 30, b: 5, c: 10, d: 50 })] } }, []);
  click('association'); await p.tick2();
  assert.match(p.$('dc-evidence').textContent, /Case ids are not available for this lead: its elements are not all in the element list of this batch\./);
  assert.strictEqual(asked.length, 0);
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|localStorage/.test(script));
});
