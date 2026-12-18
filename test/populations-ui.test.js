// Row PP3 tests: Populations tab (list and detail panel). Run: node --test test/populations-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:populations -->'), html.indexOf('<!-- END:populations -->'));

test('the tab and the panel exist with a reload button, a list and a detail region', () => {
  assert.match(html, /<button role="tab" id="tab-populations" aria-controls="panel-populations" aria-selected="false" data-tab="populations">Populations<\/button>/);
  assert.ok(panel.includes('id="panel-populations"') && panel.includes('aria-labelledby="tab-populations"'));
  for (const id of ['pp-reload', 'pp-status', 'pp-list', 'pp-detail', 'pp-res', 'pp-sys', 'pp-time', 'pp-ds', 'pp-used']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /id="pp-detail"[^>]*hidden/);
  for (const h of ['Population', 'Patients', 'Resources', 'Last import', 'Summary', 'Code systems', 'Time kinds', 'Stored dataset hashes']) assert.ok(panel.includes(`>${h}<`), h);
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html), 'values are written with textContent only');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);   // every block parses
});

// A small fake page: enough of the DOM for the Populations script. Text is only ever set through textContent.
function page() {
  const els = {};
  class El {
    constructor(tag) { this.tag = tag; this.kids = []; this.on = {}; this.attrs = {}; this.hidden = false; this._text = ''; this.nodeType = 1; }
    get textContent() { return this._text + this.kids.map((k) => k.textContent).join(''); }
    set textContent(v) { this._text = String(v); this.kids = []; }
    appendChild(k) { this.kids.push(k); return k; }
    addEventListener(n, f) { this.on[n] = f; }
    setAttribute(k, v) { this.attrs[k] = v; }
    focus() { this.focused = true; }
  }
  const document = { getElementById: (id) => (els[id] = els[id] || new El('x')), createElement: (t) => new El(t) };
  return { els, document };
}
const rowsOf = (body) => body.kids.map((tr) => tr.kids.map((td) => td.textContent));
function script() {
  const a = html.indexOf('(function () {\n  // Row PP3'), b = html.indexOf("(function () {\n  var tabs = ");
  assert.ok(a > 0 && b > a, 'populations script markers');
  return html.slice(a, b);
}
const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const tick = () => new Promise((r) => setTimeout(r, 5));

const LIST = { success: true, truncated: false, populations: [
  { key: 'batch:demo_1', type: 'batch', name: 'demo_1', patients: '<5', resources: { Patient: '<5', Observation: 80 }, imported: { first: '2026-12-01T00:00:00.000Z', last: '2026-12-02T08:30:00.000Z' }, summary: { state: 'fresh', computed_at: '2026-12-03T00:00:00.000Z' } },
  { key: 'group:demo', type: 'group', name: 'demo', batches: 2, patients: 42, resources: { Patient: 53 }, imported: { first: null, last: null }, summary: { state: 'none', computed_at: null } }] };
const DETAIL = { success: true, key: 'group:demo', patients: 42, resources: { Patient: 53, Condition: '<5' }, imported: { first: null, last: null }, summary: { state: 'none' }, members: ['demo_1', 'demo_2'],
  elements: { views: 1, batches: 2 }, code_systems: [{ resource: 'Condition', system: '', count: '<5', patients: '<5' }], code_systems_truncated: false,
  time_kinds: [{ kind: 'none', precision: 'none', count: 40 }], datasets: [{ batch: 'demo_1', hash: null, computed_at: null }, { batch: 'demo_2', hash: 'ab'.repeat(32), computed_at: '2026-12-03T00:00:00.000Z' }],
  hash_note: 'The hash is the one stored.', used_by: { runs: null, patients: null, recorded: false, note: 'Not recorded yet: C11.' } };

function run(routes) {
  const { els, document } = page(), calls = [], cleared = [], inits = [];
  const fetch = async (u, init) => { calls.push(u); inits.push(init); const r = routes[(init && init.method === 'DELETE' ? 'DELETE ' : '') + u]; return r instanceof Function ? r() : r; };
  const window = { ElementData: { clear: () => cleared.push(1) } };
  new Function('document', 'fetch', 'window', script())(document, fetch, window);
  return { els, calls, cleared, inits, window };
}

test('opening the tab lists every population with masked counts and a Details button each', async () => {
  const t = run({ '/api/populations': reply(200, LIST) });
  t.els['tab-populations'].on.click();
  await tick();
  assert.strictEqual(t.els['pp-status'].textContent, '2 populations.');
  assert.deepStrictEqual(rowsOf(t.els['pp-list']).map((r) => r.slice(0, 6)), [
    ['demo_1', 'batch', '<5', 'Patient <5, Observation 80', '2026-12-02 08:30 UTC', 'fresh'],
    ['demo', 'group of 2', '42', 'Patient 53', '', 'not calculated']]);
  const btn = t.els['pp-list'].kids[1].kids[6].kids[0];
  assert.deepStrictEqual([btn.tag, btn.type, btn.attrs['aria-label']], ['button', 'button', 'Details of group:demo']);
});

test('Details reads the encoded key and fills the panel; a number never goes in as markup', async () => {
  const t = run({ '/api/populations': reply(200, LIST), '/api/populations/group%3Ademo': reply(200, { ...DETAIL, code_systems: [{ ...DETAIL.code_systems[0], system: '<img src=x onerror=alert(1)>' }] }) });
  t.els['tab-populations'].on.click(); await tick();
  t.els['pp-list'].kids[1].kids[6].kids[0].on.click(); await tick();
  assert.ok(t.calls.includes('/api/populations/group%3Ademo'));
  assert.deepStrictEqual([t.els['pp-detail'].hidden, t.els['pp-detail-h'].textContent, t.els['pp-detail-h'].focused], [false, 'Details: group:demo', true]);
  assert.match(t.els['pp-head'].textContent, /Patients 42\..*Batches: demo_1, demo_2\. Element views: 1 of 2\./);
  assert.deepStrictEqual(rowsOf(t.els['pp-res']), [['Patient', '53'], ['Condition', '<5']]);
  assert.deepStrictEqual(rowsOf(t.els['pp-sys']), [['Condition', '<img src=x onerror=alert(1)>', '<5', '<5']]);   // shown as text
  assert.deepStrictEqual(rowsOf(t.els['pp-ds']), [['demo_1', 'not stored yet', ''], ['demo_2', 'ab'.repeat(32), '2026-12-03 00:00 UTC']]);
  assert.strictEqual(t.els['pp-used'].textContent, 'Not recorded yet: C11.');
});

test('an error shows its HTTP status and code; a missing population closes the details on reload', async () => {
  const routes = { '/api/populations': reply(200, LIST), '/api/populations/group%3Ademo': reply(500, { code: 'POPULATIONS_FAILED', db_code: '42804' }) };
  const t = run(routes);
  t.els['tab-populations'].on.click(); await tick();
  t.els['pp-list'].kids[1].kids[6].kids[0].on.click(); await tick();
  assert.strictEqual(t.els['pp-detail-status'].textContent, 'The details could not be read (HTTP 500, POPULATIONS_FAILED, database code 42804).');
  routes['/api/populations'] = reply(200, { ...LIST, populations: [LIST.populations[0]] });
  t.els['pp-reload'].on.click(); await tick();
  assert.strictEqual(t.els['pp-detail'].hidden, true, 'the shown population is gone');
  assert.strictEqual(t.cleared.length, 1, 'Reload clears the shared element cache');
  routes['/api/populations'] = reply(403, { code: 'FORBIDDEN' });
  t.els['tab-populations'].on.click(); await tick();
  assert.strictEqual(t.els['pp-status'].textContent, 'The populations could not be read (HTTP 403, FORBIDDEN).');
});

test('an import clears the element cache and closes the open details', async () => {
  const t = run({ '/api/populations': reply(200, LIST), '/api/populations/batch%3Ademo_1': reply(200, DETAIL) });
  t.els['tab-populations'].on.click(); await tick();
  t.els['pp-list'].kids[0].kids[6].kids[0].on.click(); await tick();
  t.window.Populations.invalidate();
  assert.deepStrictEqual([t.cleared.length, t.els['pp-detail'].hidden, t.els['pp-list'].kids.length], [1, true, 0]);
  assert.match(html, /window\.ElementData\.clear\(\);[^\n]*\n\s*if \(window\.Populations\) window\.Populations\.invalidate\(\);/);   // the import code calls it
});

test('a slow answer for an earlier choice is dropped', async () => {
  let release;
  const slow = () => new Promise((r) => { release = () => r(reply(200, { ...DETAIL, key: 'batch:demo_1', patients: 1 })); });
  const t = run({ '/api/populations': reply(200, LIST), '/api/populations/batch%3Ademo_1': slow, '/api/populations/group%3Ademo': reply(200, DETAIL) });
  t.els['tab-populations'].on.click(); await tick();
  t.els['pp-list'].kids[0].kids[6].kids[0].on.click();
  t.els['pp-list'].kids[1].kids[6].kids[0].on.click(); await tick();
  release(); await tick();
  assert.match(t.els['pp-head'].textContent, /^Patients 42\./);
});

// Row PP7: delete section of the detail panel.
const PLAN = { success: true, ok: true, key: 'group:demo', batches: ['demo_1', 'demo_2'], tables: [{ name: 'a', rows: '<5' }, { name: 'b', rows: 9 }], views: ['cce_demo_1'], summaries: '<5', runs: { recorded: false, note: 'Not recorded yet.' }, will_keep: 'Patterns stay.' };
async function opened(extra = {}) {
  const t = run({ '/api/populations': reply(200, LIST), '/api/populations/group%3Ademo': reply(200, DETAIL), '/api/populations/group%3Ademo/delete-plan': reply(200, PLAN), ...extra });
  t.els['tab-populations'].on.click(); await tick();
  t.els['pp-list'].kids[1].kids[6].kids[0].on.click(); await tick();
  return t;
}

test('delete: the panel has a plan button, a typed confirmation and a disabled delete button; no markup is built', () => {
  for (const id of ['pp-del-plan', 'pp-del-box', 'pp-del-text', 'pp-del-label', 'pp-del-confirm', 'pp-del-go', 'pp-del-status']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /id="pp-del-box" hidden/);
  assert.match(panel, /id="pp-del-go" disabled/);
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html));
});

test('delete: the plan is shown first; the button stays off until the exact name is typed; no DELETE before that', async () => {
  const t = await opened();
  assert.strictEqual(t.els['pp-del-box'].hidden, true);
  t.els['pp-del-plan'].on.click(); await tick();
  assert.ok(t.calls.includes('/api/populations/group%3Ademo/delete-plan'));
  assert.match(t.els['pp-del-text'].textContent, /remove 2 tables, 1 element views and <5 stored summaries from 2 batch\(es\): demo_1, demo_2\..*Patterns stay\./);
  assert.strictEqual(t.els['pp-del-box'].hidden, false);
  for (const v of ['', 'demo', 'group:Demo', 'batch:demo']) { t.els['pp-del-confirm'].value = v; t.els['pp-del-confirm'].on.input(); assert.strictEqual(t.els['pp-del-go'].disabled, true, JSON.stringify(v)); }
  t.els['pp-del-go'].on.click(); await tick();
  assert.ok(!t.inits.some((i) => i && i.method === 'DELETE'), 'nothing was sent');
  assert.match(t.els['pp-del-label'].textContent, /type exactly: group:demo .*including "group:"/);   // the page says what to type
  t.els['pp-del-confirm'].value = ' group:demo '; t.els['pp-del-confirm'].on.input();
  assert.strictEqual(t.els['pp-del-go'].disabled, false, 'spaces around the key are ignored');
});

test('delete: a typed name sends DELETE with the confirm text, then clears the element cache, closes the panel and reloads the list', async () => {
  let after = false;
  const t = await opened({ '/api/populations': () => reply(200, after ? { ...LIST, populations: [LIST.populations[0]] } : LIST), 'DELETE /api/populations/group%3Ademo': reply(200, { success: true }) });
  t.els['pp-del-plan'].on.click(); await tick();
  t.els['pp-del-confirm'].value = 'group:demo'; t.els['pp-del-confirm'].on.input();
  after = true;
  t.els['pp-del-go'].on.click(); await tick();
  const d = t.inits.find((i) => i && i.method === 'DELETE');
  assert.deepStrictEqual([d.method, JSON.parse(d.body)], ['DELETE', { confirm: 'group:demo' }]);
  assert.strictEqual(t.cleared.length, 1);
  assert.strictEqual(t.els['pp-detail'].hidden, true);
  assert.strictEqual(t.els['pp-status'].textContent, 'Deleted group:demo. A record of the delete was kept. 1 populations.');
  assert.strictEqual(t.els['pp-list'].kids.length, 1);
});

test('delete: a refusal is explained and nothing is cleared; a non-admin gets a plain message', async () => {
  const t = await opened({ 'DELETE /api/populations/group%3Ademo': reply(409, { code: 'JOB_RUNNING' }) });
  t.els['pp-del-plan'].on.click(); await tick();
  t.els['pp-del-confirm'].value = 'group:demo'; t.els['pp-del-confirm'].on.input();
  t.els['pp-del-go'].on.click(); await tick();
  assert.strictEqual(t.els['pp-del-status'].textContent, 'A job is still running on this population. Cancel it or wait.');
  assert.deepStrictEqual([t.cleared.length, t.els['pp-detail'].hidden], [0, false]);
  const u = await opened({ '/api/populations/group%3Ademo/delete-plan': reply(403, { code: 'FORBIDDEN' }) });
  u.els['pp-del-plan'].on.click(); await tick();
  assert.strictEqual(u.els['pp-del-status'].textContent, 'Only an administrator can delete a population.');
  assert.strictEqual(u.els['pp-del-box'].hidden, true);
});

test('delete: opening another population resets the plan and the typed name', async () => {
  const t = await opened({ '/api/populations/batch%3Ademo_1': reply(200, DETAIL) });
  t.els['pp-del-plan'].on.click(); await tick();
  t.els['pp-del-confirm'].value = 'group:demo'; t.els['pp-del-confirm'].on.input();
  t.els['pp-list'].kids[0].kids[6].kids[0].on.click(); await tick();
  assert.deepStrictEqual([t.els['pp-del-box'].hidden, t.els['pp-del-confirm'].value, t.els['pp-del-go'].disabled, t.els['pp-del-text'].textContent], [true, '', true, '']);
});
