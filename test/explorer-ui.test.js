// Rows OA3, OA4a and OA4b: the Explorer tab list, the case view and its timeline. No browser: the script runs against a small stand-in page. Run: node --test test/explorer-ui.test.js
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
  for (const id of ['ex-batch', 'ex-q', 'ex-el', 'ex-sort', 'ex-limit', 'ex-go', 'ex-status', 'ex-list', 'ex-prev', 'ex-next', 'ex-untick', 'ex-case', 'ex-back', 'ex-case-title', 'ex-case-status', 'ex-case-summary', 'ex-case-note', 'ex-case-groups', 'ex-case-tl-svg', 'ex-case-tl-list', 'ex-case-tl-undated', 'ex-case-tl-note', 'ex-case-tl-legend']) assert.ok(panel.includes(`id="${id}"`), id);
  for (const id of ['ex-batch', 'ex-q', 'ex-el', 'ex-sort', 'ex-limit']) assert.ok(panel.includes(`for="${id}"`), `label for ${id}`);
  assert.match(panel, /id="panel-explorer"[^>]*hidden>/);
  assert.match(panel, /id="ex-results" hidden>/);
  assert.match(panel, /id="ex-case" hidden>/);
  for (const v of ['case_id', 'case_id_desc', 'points_desc', 'points_asc']) assert.ok(panel.includes(`value="${v}"`), v);
  for (const v of ['25', '50', '100']) assert.ok(panel.includes(`<option value="${v}">`), v);
  for (const h of ['Tick', 'Case id', 'Data points', 'Open']) assert.ok(panel.includes(`<th>${h}</th>`), h);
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
  const els = {}, doc = { getElementById: (id) => (els[id] = els[id] || make()), createElement: () => make(), createElementNS: (ns, tag) => Object.assign(make(), { tag, ns }) };
  els['ex-batch'] = Object.assign(make(), { isSelect: true });
  els['ex-results'] = Object.assign(make(), { hidden: true });   // the page's own hidden attribute
  els['ex-case'] = Object.assign(make(), { hidden: true });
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
  const cells = () => els['ex-list'].children.map((tr) => tr.children.slice(1, 5).map((td) => String(td.textContent)));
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

// ---- row OA4a: one case ----
const kase = (extra = {}) => ({ success: true, batch: 'demo', case_id: '<b>c1</b>', total: 5, per_group_limit: 200, counts_are: 'distinct data points', groups: [
  { group: 'conditions', total: 1, shown: 1, truncated: false, items: [{ resource: 'Condition', code: 'E11', display: '<i>Diabetes</i>', t: '2020-01-02', t_end: null, t_kind: 'recorded', t_precision: 'day', value: null, unit: null, value_code: null, status: 'active', copies: 2 }] },
  { group: 'medications', total: 0, shown: 0, truncated: false, items: [] },
  { group: 'labs', total: 300, shown: 2, truncated: true, items: [
    { resource: 'Observation', code: '718-7', display: 'Hemoglobin', t: '2020-02-01', t_end: null, t_kind: 'effective', t_precision: 'day', value: 9.1, unit: 'g/dL', value_code: null, status: 'final', copies: 1, flag: 'low', range: { low: 12, high: 16, unit: 'g/dL', source: 'demo default' } },
    { resource: 'Observation', code: 'x', display: 'Note', t: null, t_end: null, t_kind: null, t_precision: null, value: null, unit: null, value_code: 'positive', status: 'final', copies: 1 }] },
  { group: 'procedures', total: 0, shown: 0, truncated: false, items: [] }, { group: 'encounters', total: 1, shown: 1, truncated: false, items: [{ resource: 'Encounter', code: 'AMB', display: 'Visit', t: '2020-01-02', t_end: '2020-01-03', t_kind: 'period', t_precision: 'day', value: null, unit: null, value_code: null, status: 'finished', copies: 1 }] },
  { group: 'allergies', total: 0, shown: 0, truncated: false, items: [] }, { group: 'other', total: 0, shown: 0, truncated: false, items: [] }], ...extra });
const route = (c) => async (url) => (url.startsWith('/api/explorer/patient?') ? (typeof c === 'function' ? c(url) : c) : page(0, ['<b>c1</b>', 'c2'], 2));
const rowsOf = (tbody) => tbody.children.map((tr) => tr.children.map((c) => String(c.textContent)));
const tableOf = (u, n) => u.els['ex-case-groups'].children.filter((c) => c.className === 'wide')[n].children[0];
const openFirst = async (u) => { await u.open(); await u.search(); u.els['ex-list'].children[0].children[5].children[0].listeners.click(); await u.tick(); await u.tick(); };

test('every list row has an Open button that asks for that case in that batch, then the list hides and the case shows', async () => {
  const u = run(route(kase()));
  await u.open(); await u.search();
  const open = u.els['ex-list'].children[0].children[5].children[0];
  assert.strictEqual([open.type, open.textContent, open.attrs['aria-label']].join('|'), 'button|Open|Open case <b>c1</b>');
  u.els['ex-q'].value = 'typed later'; open.listeners.click(); await u.tick(); await u.tick();
  assert.strictEqual(u.calls[1], '/api/explorer/patient?batch=demo&id=%3Cb%3Ec1%3C%2Fb%3E');
  assert.deepStrictEqual([u.els['ex-results'].hidden, u.els['ex-case'].hidden], [true, false]);
  assert.strictEqual(u.els['ex-case-title'].textContent, 'Case <b>c1</b> (batch demo)');
  assert.strictEqual(u.els['ex-case-summary'].textContent, '5 distinct data points: Conditions 1, Medications 0, Labs and observations 300, Procedures 0, Encounters 1, Allergies 0, Other 0.');
  assert.match(u.els['ex-case-note'].textContent, /Duplicates are shown once.*at most 200/);
});

test('one heading and one table per group: empty groups say so, a cut group says how many are shown, labs carry flag and range, no time is said', async () => {
  const u = run(route(kase()));
  await openFirst(u);
  const heads = u.els['ex-case-groups'].children.filter((c) => c.children.length === 0 && /\(\d+\)$/.test(c.textContent)).map((c) => c.textContent);
  assert.deepStrictEqual(heads, ['Conditions (1)', 'Medications (0)', 'Labs and observations (300)', 'Procedures (0)', 'Encounters (1)', 'Allergies (0)', 'Other (0)']);
  const texts = u.els['ex-case-groups'].children.map((c) => String(c.textContent));
  assert.strictEqual(texts.filter((x) => x === 'None for this case.').length, 4);
  assert.ok(texts.includes('Showing the first 2 of 300.'));
  const cond = tableOf(u, 0), labs = tableOf(u, 1), enc = tableOf(u, 2);
  assert.deepStrictEqual(cond.children[0].children.map((c) => c.textContent), ['Time', 'Resource', 'Code', 'Name', 'Value', 'Status', 'Copies']);
  assert.deepStrictEqual(rowsOf(cond.children[1])[0], ['2020-01-02 (recorded, day)', 'Condition', 'E11', '<i>Diabetes</i>', '', 'active', '2']);
  assert.deepStrictEqual(labs.children[0].children.map((c) => c.textContent), ['Time', 'Resource', 'Code', 'Name', 'Value', 'Flag', 'Reference range', 'Status', 'Copies']);
  assert.deepStrictEqual(rowsOf(labs.children[1]), [['2020-02-01 (effective, day)', 'Observation', '718-7', 'Hemoglobin', '9.1 g/dL', 'low', '12 to 16 g/dL (demo default)', 'final', '1'], ['no time', 'Observation', 'x', 'Note', 'positive', '', '', 'final', '1']]);
  assert.strictEqual(rowsOf(enc.children[1])[0][0], '2020-01-02 to 2020-01-03 (period, day)');
});

test('Back to the list shows the page again; a new search or a batch change leaves the case; a missing case and a failure are said', async () => {
  const u = run(route(kase()));
  await openFirst(u);
  u.els['ex-back'].listeners.click();
  assert.deepStrictEqual([u.els['ex-results'].hidden, u.els['ex-case'].hidden, u.els['ex-list'].children.length], [false, true, 2]);
  await openFirst(u); await u.search();
  assert.deepStrictEqual([u.els['ex-results'].hidden, u.els['ex-case'].hidden], [false, true]);
  await openFirst(u); u.els['ex-batch'].value = 'other'; u.els['ex-batch'].listeners.change();
  assert.deepStrictEqual([u.els['ex-results'].hidden, u.els['ex-case'].hidden, u.els['ex-case-groups'].children.length], [true, true, 0]);
  const gone = run(route(() => { throw { status: 404, code: 'NO_CASE' }; })); await openFirst(gone);
  assert.strictEqual(gone.els['ex-case-status'].textContent, 'This batch has no data points for that case id.');
  const bad = run(route(() => { throw { status: 500, code: 'EXPLORER_FAILED' }; })); await openFirst(bad);
  assert.match(bad.els['ex-case-status'].textContent, /The case could not be read \(HTTP 500, EXPLORER_FAILED\)/);
});

test('an old case answer is ignored when a newer Open was pressed', async () => {
  let slow; const answers = [new Promise((r) => { slow = r; }), Promise.resolve(kase({ case_id: 'second' }))];
  const u = run(async (url) => (url.startsWith('/api/explorer/patient?') ? answers.shift() : page(0, ['a', 'b'], 2)));
  await u.open(); await u.search();
  u.els['ex-list'].children[0].children[5].children[0].listeners.click(); u.els['ex-list'].children[1].children[5].children[0].listeners.click(); await u.tick(); await u.tick();
  slow(kase({ case_id: 'first' })); await u.tick(); await u.tick();
  assert.strictEqual(u.els['ex-case-title'].textContent, 'Case second (batch demo)');
});

// ---- row OA4b: the case timeline ----
test('layout: dated points in time order, one lane per group that has some, a period gets an end, touching marks move down, undated are kept apart', () => {
  const { layout } = run(route(kase())).win.Explorer;
  const ev = [{ grp: 'a', t: '2020-01-01', t_end: '2020-01-10' }, { grp: 'a', t: '2020-01-01' }, { grp: 'b', t: null }, { grp: 'b', t: '2020-03-01' }, { grp: 'c', t: 'not a date' }, { grp: 'a', t: '2020-01-05', t_end: '2019-01-01' }];
  const m = layout(ev, ['a', 'b', 'c']);
  assert.strictEqual(JSON.stringify(m.order), '[0,1,5,3]');
  assert.strictEqual(JSON.stringify(m.undated), '[2,4]');
  assert.strictEqual(JSON.stringify(m.lanes.map((l) => l.key)), '["a","b"]', 'a lane with nothing dated is not drawn');
  const mk = (i) => m.marks.find((k) => k.i === i);
  assert.ok(mk(0).x2 > mk(0).x && mk(1).x2 === null && mk(5).x2 === null, 'an end before the start is ignored');
  assert.ok(mk(1).row > mk(0).row, 'a mark inside an earlier bar moves to the next row');
  assert.ok(mk(3).x > mk(5).x && m.ticks.length === 5 && m.ticks[0].label === '2020-01-01' && m.ticks[4].label === '2020-03-01');
  assert.deepStrictEqual([layout([{ grp: 'a', t: null }], ['a']).marks.length, layout([], ['a']).height], [0, 0]);
  assert.strictEqual(layout([{ grp: 'a', t: '2020-01-01' }], ['a']).marks[0].x > 0, true, 'one day alone still gets a span');
});

test('the case view draws one shape per resource, a bar for a period, a title and a text list; no-time rows are listed and not drawn', async () => {
  const u = run(route(kase()));
  await openFirst(u);
  const svg = u.els['ex-case-tl-svg'].children[0];
  assert.deepStrictEqual([svg.tag, svg.attrs.role, svg.attrs.viewBox.split(' ').length], ['svg', 'img', 4]);
  assert.match(svg.attrs['aria-label'], /3 data points with a time/);
  const marks = svg.children.filter((c) => c.attrs.class === 'ex-case-tl-mark');
  assert.strictEqual(marks.length, 3, 'the undated lab is not drawn');
  const shapes = marks.map((g) => g.children.filter((c) => c.tag !== 'title' && c.tag !== 'line').map((c) => c.tag).join('+'));
  assert.deepStrictEqual(shapes, ['circle', 'path', 'rect'], 'condition circle, encounter diamond, lab square');
  assert.ok(marks[1].children.some((c) => c.tag === 'line'), 'the encounter period has a bar');
  assert.deepStrictEqual(marks.map((g) => g.children[g.children.length - 1].textContent), [
    '2020-01-02: <i>Diabetes</i> (Condition, E11) (recorded), 2 copies', '2020-01-02: Visit (Encounter, AMB) (period)', '2020-02-01: Hemoglobin (Observation, 718-7), 9.1 g/dL (effective)']);
  assert.deepStrictEqual(u.els['ex-case-tl-list'].children.map((li) => li.textContent), marks.map((g) => g.children[g.children.length - 1].textContent));
  assert.deepStrictEqual(u.els['ex-case-tl-undated'].children.map((li) => li.textContent), ['no time: Note (Observation, x), positive']);
  assert.strictEqual(u.els['ex-case-tl-note'].textContent, 'Drawn: 3 data points with a time. Not drawn: 1 with no time (listed below the list). Only the data points shown in the tables below are on the timeline.');
  assert.strictEqual(u.els['ex-case-tl-legend'].textContent, 'Shapes: circle = Condition; diamond = Encounter; square = Observation. A bar is a period.');
  const labels = svg.children.filter((c) => c.tag === 'text').map((c) => c.textContent);
  assert.ok(labels.includes('Conditions') && labels.includes('Labs and observations') && labels.includes('Encounters') && !labels.includes('Medications'));
});

test('a case with no time at all draws nothing and says so; an empty case says so; the timeline is cleared when the case is closed', async () => {
  const none = kase(); none.groups.forEach((g) => g.items.forEach((it) => { it.t = null; it.t_end = null; }));
  const u = run(route(none)); await openFirst(u);
  assert.strictEqual(u.els['ex-case-tl-svg'].children.length, 0);
  assert.match(u.els['ex-case-tl-note'].textContent, /^Drawn: 0 data points with a time\. Not drawn: 4 with no time/);
  assert.strictEqual(u.els['ex-case-tl-undated'].children.length, 4);
  const full = run(route(kase())); await openFirst(full); full.els['ex-back'].listeners.click();
  assert.deepStrictEqual([full.els['ex-case-tl-svg'].children.length, full.els['ex-case-tl-list'].children.length, full.els['ex-case-tl-note'].textContent], [0, 0, '']);
});
