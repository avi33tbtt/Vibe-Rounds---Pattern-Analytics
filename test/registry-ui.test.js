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
  const fetch = async (url, opts) => { calls.push([url, opts]); const a = await reply(url, opts); return { ok: a.ok, json: async () => a.j }; };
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
const chips = (row) => row.children.slice(5, 8).map((td) => td.children[0].textContent);
test('D6c: statistical, AI and human status are three separate chips in three cells, never merged', async () => {
  const pat = P('PAT-000001', 'T', { stat_status: 'insufficient_data', ai_status: { state: 'stale' }, human_status: { state: 'verified', current: false } });
  const p = page(async () => ({ ok: true, j: { success: true, total: 1, patterns: [pat] } }));
  p.$('rg-refresh').on.click(); await tick();
  const row = p.$('rg-rows').children[0];
  assert.strictEqual(row.children.length, 9);   // D7a added the Open cell
  assert.deepStrictEqual(chips(row), ['Statistical: insufficient data', 'AI: stale (run changed)', 'Human: decision on record (older run)']);
  assert.deepStrictEqual(row.children.slice(5, 8).map((td) => td.children[0].className), ['chip chip-stat', 'chip chip-ai', 'chip chip-human']);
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

// ---- Row D7a: pattern page shell ----
const FULL = (extra = {}) => ({ ...P('PAT-000003', 'x'), versions: [{ version: 1, title: 'old title' }, { version: 2, title: 'A with B <i>' }], stat_status: 'supported', ai_status: { state: 'reviewed' }, human_status: { state: 'none' }, ...extra });
async function listed(reply) {
  const p = page(async (url) => (url === '/api/patterns?limit=50' ? { ok: true, j: { success: true, total: 1, patterns: [FULL()] } } : reply(url)));
  p.$('tab-registry').on.click(); await tick();
  return { p, open: () => p.$('rg-rows').children[0].children[8].children[0].on.click() };
}
test('D7a: Open reads GET /api/patterns/:id and shows id, title, kind, version, label and the three separate chips; Back returns to the list', async () => {
  const { p, open } = await listed(async () => ({ ok: true, j: { success: true, pattern: FULL() } }));
  open(); await tick();
  assert.strictEqual(p.calls[1][0], '/api/patterns/PAT-000003'); assert.strictEqual(p.calls[1][1].credentials, 'same-origin');
  assert.strictEqual(p.$('rg-list-view').hidden, true); assert.strictEqual(p.$('rg-page').hidden, false); assert.strictEqual(p.$('rg-head').hidden, false);
  assert.strictEqual(p.$('rg-head-title').text, 'PAT-000003: A with B <i>');   // the current version's title, markup stays text
  assert.strictEqual(p.$('rg-head-line').text, 'Kind: hypothesis. Current version: v2. Label: Draft.');
  assert.deepStrictEqual(p.$('rg-head-chips').children.map((c) => c.text), ['Statistical: supported', 'AI: reviewed', 'Human: no decision']);
  assert.strictEqual(p.$('rg-page-status').text, '');
  p.$('rg-back').on.click();
  assert.deepStrictEqual([p.$('rg-list-view').hidden, p.$('rg-page').hidden, p.$('rg-head').hidden], [false, true, true]);
});
test('D7a: loading, not found, refusal and unreachable server are each explained; no label means "no evidence run"', async () => {
  let r = new Promise(() => {});
  const { p, open } = await listed(() => r);
  open(); await tick(); assert.strictEqual(p.$('rg-page-status').text, 'Loading PAT-000003...'); assert.strictEqual(p.$('rg-head').hidden, true);
  r = Promise.resolve({ ok: false, status: 404, j: { success: false, code: 'NO_PATTERN', error: 'That pattern does not exist.' } }); open(); await tick();
  assert.strictEqual(p.$('rg-page-status').text, 'That pattern does not exist.'); assert.strictEqual(p.$('rg-head').hidden, true);
  r = Promise.resolve({ ok: false, status: 403, j: { success: false, error: 'Not allowed.' } }); open(); await tick(); assert.strictEqual(p.$('rg-page-status').text, 'Not allowed.');
  r = Promise.reject(new Error('x')); open(); await tick(); assert.match(p.$('rg-page-status').text, /could not be reached/);
  r = Promise.resolve({ ok: true, j: { success: true, pattern: FULL({ lifecycle: { label: null } }) } }); open(); await tick();
  assert.match(p.$('rg-head-line').text, /Label: no evidence run\./);
});
test('D7a: a slow older answer never replaces a newer one, and Back cancels a pending one', async () => {
  const gates = [];
  const { p, open } = await listed(() => new Promise((res) => gates.push(res)));
  open(); open(); await tick();
  gates[1]({ ok: true, j: { success: true, pattern: FULL({ id: 'PAT-000003', versions: [{ version: 2, title: 'new' }] }) } }); await tick();
  gates[0]({ ok: true, j: { success: true, pattern: FULL({ versions: [{ version: 2, title: 'old' }] }) } }); await tick();
  assert.match(p.$('rg-head-title').text, /new/);
  open(); await tick(); p.$('rg-back').on.click(); gates[2]({ ok: true, j: { success: true, pattern: FULL() } }); await tick();
  assert.strictEqual(p.$('rg-head').hidden, true); assert.strictEqual(p.$('rg-page').hidden, true);
  assert.ok(['rg-page', 'rg-back', 'rg-head', 'rg-head-chips'].every((id) => panel.includes(`id="${id}"`)));
});

// ---- Row D7b: definition in words and version list ----
const S1 = (c) => ({ system: 'http://snomed.info/sct', code: c });
const V = (version, title, definition, more = {}) => ({ version, title, definition, definition_hash: 'abcdef0123456789'.replace('abcdef01', 'a1b2c3d' + version), created_by: 'sita@example.org', created_at: '2026-12-19T08:30:00.000Z', ...more });
const SEQ = { kind: 'sequence', steps: [S1('A'), S1('B'), S1('C')], window: 365, max_gap_days: 90, scope: { require: [S1('DM')], age_min: 18, sex: 'female' }, parameters: { min_exposed: 20, q_max: 0.05 } };
const ASSOC = { kind: 'association', a: S1('A'), b: S1('B'), scope: {}, parameters: {} };
async function opened(pattern) {
  const { p, open } = await listed(async () => ({ ok: true, j: { success: true, pattern } }));
  open(); await tick(); return p;
}
const lines = (p) => p.$('rg-def').children.map((c) => c.text);
test('D7b: the current version is shown in words, element names as coded, and nothing is added', async () => {
  const p = await opened(FULL({ current_version: 2, versions: [V(1, 'first', ASSOC), V(2, 'A then B then C', SEQ)] }));
  assert.strictEqual(p.$('rg-def-h').text, 'Definition of version 2 (current)');
  assert.deepStrictEqual(lines(p), ['Kind: sequence.', 'Steps, in the order listed: 1. http://snomed.info/sct A; 2. http://snomed.info/sct B; 3. http://snomed.info/sct C.',
    'Order rule: each step is looked for after the one before it, within the window.', 'Window: 365 days.', 'Longest gap between steps: 90 days.',
    'Cohort: has all of http://snomed.info/sct DM, age from 18, sex female.', 'Settings: min exposed 20, q max 0.05.']);
  assert.ok(!/cause|because|leads to|drives|risk|treat/i.test(lines(p).join(' ')), 'no cause or clinical wording is added');
});
test('D7b: the version list has number, title, who, when and a short hash, newest first; a click shows that version\'s definition', async () => {
  const p = await opened(FULL({ current_version: 2, versions: [V(1, 'first <b>', ASSOC), V(2, 'second', SEQ)] }));
  const rows = p.$('rg-versions').children;
  assert.deepStrictEqual(rows[0].children.slice(0, 5).map((c) => c.text), ['v2 (current)', 'second', 'sita@example.org', '2026-12-19 08:30', 'a1b2c3d2']);
  assert.deepStrictEqual(rows[1].children.slice(0, 5).map((c) => c.text), ['v1', 'first <b>', 'sita@example.org', '2026-12-19 08:30', 'a1b2c3d1']);
  rows[1].children[5].children[0].on.click();
  assert.strictEqual(p.$('rg-def-h').text, 'Definition of version 1');
  assert.deepStrictEqual(lines(p).slice(0, 3), ['Kind: association.', 'Pair: http://snomed.info/sct A with http://snomed.info/sct B.', 'Order rule: none. An association has no order.']);
  assert.strictEqual(lines(p).at(-2), 'Cohort: all patients.'); assert.strictEqual(lines(p).at(-1), 'Settings: none.');
  rows[0].children[5].children[0].on.click(); assert.strictEqual(p.$('rg-def-h').text, 'Definition of version 2 (current)');
});
test('D7b: anomaly and temporal definitions are worded from their fields; a missing definition or version list says so', async () => {
  const an = { kind: 'anomaly', mode: 'pair', elements: [S1('A'), S1('B')], scope: {}, parameters: {} };
  let p = await opened(FULL({ current_version: 1, versions: [V(1, 't', an)] }));
  assert.deepStrictEqual(lines(p).slice(0, 2), ['Kind: anomaly.', 'Mode: pair.']); assert.match(lines(p)[2], /^Elements: http:\/\/snomed\.info\/sct A; /);
  p = await opened(FULL({ current_version: 1, versions: [V(1, 't', { kind: 'temporal', anchor: S1('A'), measure: S1('L'), pre_days: 30, post_days: 60, scope: {}, parameters: {} })] }));
  assert.deepStrictEqual(lines(p).slice(1, 3).map((x) => x.replace(/http:\/\/snomed\.info\/sct /g, '')), ['Anchor: A. Measure: L.', 'Days before: 30. Days after: 60.']);
  p = await opened(FULL({ current_version: 1, versions: [V(1, 't', null)] })); assert.deepStrictEqual(lines(p), ['No definition is stored for this version.']);
  p = await opened(FULL({ current_version: 3, versions: [V(1, 't', ASSOC)] })); assert.strictEqual(p.$('rg-def-h').text, 'Definition'); assert.deepStrictEqual(lines(p), []);
  assert.ok(['rg-def', 'rg-versions', 'rg-def-h'].every((id) => panel.includes(`id="${id}"`)));
});

// ---- Row D7c: evidence runs ----
const EV = (id, version, more = {}) => ({ id: String(id), run_id: String(id * 10), version, stat_status: 'supported', created_at: '2026-12-19T09:15:00.000Z',
  stats: { counts: { both: 12, a_only: '<5', b_only: 30, neither: 400 }, effect: { lift: 2.5, odds_ratio: null }, q: 0.01 }, missingness: { no_time: 3 }, time_summary: { median_gap_days: 14 }, ...more });
const evRows = (p) => p.$('rg-evidence').children;
test('D7c: one entry per run, newest first, with run id, version, status, when and the numbers as saved', async () => {
  const p = await opened(FULL({ current_version: 2, versions: [V(1, 'a', ASSOC), V(2, 'b', SEQ)], evidence: [EV(1, 1), EV(3, 2, { stat_status: 'insufficient_data' }), EV(2, 2)] }));
  const rows = evRows(p);
  assert.strictEqual(rows.length, 3);
  assert.deepStrictEqual(rows.map((r) => r.children[0].text), ['Run 30', 'Run 20', 'Run 10']);   // newest first
  assert.deepStrictEqual(rows[0].children.slice(1, 4).map((c) => c.text), ['v2', 'insufficient data', '2026-12-19 09:15']);
  const d = rows[1].children[4].children.map((c) => c.text);
  assert.deepStrictEqual(d, ['Counts: both: 12; a only: <5; b only: 30; neither: 400.', 'Effect: lift: 2.5; odds ratio: not shown.', 'Q: 0.01.', 'Missingness: no time: 3.', 'Time summary: median gap days: 14.']);
  assert.strictEqual(p.$('rg-ev-note').text, '');
});
test('D7c: hidden stays hidden, small cells stay "<5", no record or patient ids are shown, markup stays text', async () => {
  const ev = EV(1, 1, { stats: { counts: { both: '<5', total: null }, sample_refs: ['Patient/123'], patient_ids: ['p1'], note: '<b>x</b>' }, missingness: { rows: [{ patient: 'p9', n: 4 }] } });
  const p = await opened(FULL({ current_version: 1, versions: [V(1, 'a', ASSOC)], evidence: [ev] }));
  const txt = evRows(p)[0].children[4].children.map((c) => c.text).join(' | ');
  assert.match(txt, /Counts: both: <5; total: not shown\./);
  assert.ok(!/Patient\/123|p1|p9|sample/i.test(txt), txt);
  assert.match(txt, /Note: <b>x<\/b>\./);
});
test('D7c: no evidence, a missing run id, a missing block and a non-object stats are each said plainly', async () => {
  let p = await opened(FULL({ current_version: 1, versions: [V(1, 'a', ASSOC)], evidence: [] }));
  assert.strictEqual(evRows(p).length, 0); assert.strictEqual(p.$('rg-ev-note').text, 'No evidence run is stored for this pattern.');
  p = await opened(FULL({ current_version: 1, versions: [V(1, 'a', ASSOC)], evidence: [EV(5, 1, { run_id: null, stat_status: '', missingness: undefined, time_summary: null, stats: 'x' })] }));
  const r = evRows(p)[0];
  assert.strictEqual(r.children[0].text, 'no run id (evidence 5)'); assert.strictEqual(r.children[2].text, 'none');
  const d = r.children[4].children.map((c) => c.text);
  assert.deepStrictEqual(d, ['Stats: none saved.', 'Missingness: none saved.', 'Time summary: not shown.']);
  assert.ok(['rg-evidence', 'rg-ev-h', 'rg-ev-note'].every((id) => panel.includes(`id="${id}"`)));
});

// ---- Row D8: provenance block ----
const RUN = (algo, kind, at, more = {}) => ({ kind, batches: ['demo'], dataset_version: [{ batch: 'demo', hash: 'abcdef0123456789', counts: { patients: 120, resources: 900 } }], algorithm: algo, algo_version: '1.2', params: { min_exposed: 20, q_max: 0.05 }, started_at: at, ...more });
const prov = (p) => p.$('rg-prov').children.map((c) => c.text);
test('D8: provenance shows dataset and version, algorithm and parameters, first and last discovery and the supporting statistics, as saved', async () => {
  const p = await opened(FULL({ current_version: 2, versions: [V(2, 'b', SEQ)], evidence: [
    EV(1, 2, { run: RUN('assoc', 'discovery', '2026-12-01T08:00:00.000Z') }), EV(2, 2, { run: RUN('assoc', 'revalidation', '2026-12-10T08:00:00.000Z') }),
    EV(3, 2, { run: RUN('assoc', 'discovery', '2026-12-15T10:30:00.000Z') }), EV(4, 1, { run: null })] }));
  assert.deepStrictEqual(prov(p), [
    'Dataset: demo. Version: demo (hash abcdef01) counts: patients: 120; resources: 900.',
    'Algorithm: assoc 1.2. Parameters: min exposed: 20; q max: 0.05.',
    'First discovery: 2026-12-01 08:00. Last discovery: 2026-12-15 10:30.',
    'Supporting statistics (latest run of version 2): status supported; counts both: 12; counts a only: <5; counts b only: 30; counts neither: 400; effect lift: 2.5; effect odds ratio: not shown; q: 0.01.']);
  assert.ok(panel.includes('<h4 id="rg-prov-h">Provenance</h4>'));
});
test('D8: no evidence, no run record and no discovery run are each said plainly; ids and markup stay out or text', async () => {
  let p = await opened(FULL({ current_version: 1, versions: [V(1, 'a', ASSOC)], evidence: [] }));
  assert.match(prov(p)[0], /No evidence run is stored for the current version/);
  p = await opened(FULL({ current_version: 1, versions: [V(1, 'a', ASSOC)], evidence: [EV(1, 1, { run: null, stats: { counts: { a: '<5' }, sample_refs: ['Patient/9'] } })] }));
  const t = prov(p); assert.match(t[0], /no run record/); assert.strictEqual(t[1], 'No discovery run is on record.');
  assert.ok(/counts a: <5\.$/.test(t[2]) && !/Patient\/9/.test(t.join(' ')));
  p = await opened(FULL({ current_version: 1, versions: [V(1, 'a', ASSOC)], evidence: [EV(1, 1, { run: RUN('<i>x</i>', 'revalidation', '2026-12-01T08:00:00.000Z', { params: {}, batches: undefined, dataset_version: null }) })] }));
  assert.deepStrictEqual(prov(p).slice(0, 3), ['Dataset: not recorded. Version: not recorded.', 'Algorithm: <i>x</i> 1.2. Parameters: none.', 'No discovery run is on record.']);
  assert.ok(panel.includes('id="rg-prov"'));
});
