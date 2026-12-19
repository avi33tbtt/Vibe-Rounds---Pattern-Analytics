// Row D4 tests: POST /api/patterns, GET /api/patterns, GET /api/patterns/:id. Fake pool and fake registry functions, no database.
// Run: node --test test/patterns-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { register } = require('../patterns-routes');
const { auth } = require('../security.js');
const { requiredPermission } = auth.pure;
const { can } = auth;
const quiet = { log() {}, warn() {}, error() {} };
const S = 'http://snomed.info/sct', el = (code) => ({ system: S, code });
const GOOD = { kind: 'hypothesis', title: 'A then B', definition: { steps: [el('A'), el('B')], window: 100 }, evidence: { stats: { n: 30 }, stat_status: 'ok' } };

async function withApp({ user = { email: 'sita@example.org' }, pool = {}, save, list, get, reviews = null } = {}, fn) {
  const app = express(), audits = [];
  app.use((req, res, next) => { if (user) req.user = user; res.on('finish', () => audits.push(req.auditDetails)); next(); });
  register(app, { getPool: () => pool, logger: quiet, save, list, get, reviews: reviews === undefined ? require('../patterns-routes').reviewsFor : () => async () => ({}) });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (method, p, body, raw) => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (e) { /* not json */ }
    return { status: r.status, json, text, headers: r.headers };
  };
  try { await fn({ call, audits }); } finally { srv.close(); }
}

test('permissions: saving needs patterns:run; reading needs only app:access', () => {
  assert.strictEqual(requiredPermission('POST', '/api/patterns'), 'patterns:run');
  assert.strictEqual(requiredPermission('GET', '/api/patterns'), 'app:access');
  assert.strictEqual(requiredPermission('GET', '/api/patterns/PAT-000001'), 'app:access');
  assert.strictEqual(can({ role: 'user' }, 'patterns:run'), false);
  assert.strictEqual(can({ role: 'reviewer' }, 'patterns:run'), true);
});

test('POST saves a Draft as the signed-in user and audits ids only', async () => {
  const seen = [];
  const save = async (pool, c, user) => { seen.push([c, user]); return { id: 'PAT-000001', version: 1, hash: 'h', evidence_id: '5', new_version: true }; };
  await withApp({ save }, async ({ call, audits }) => {
    const r = await call('POST', '/api/patterns', GOOD);
    assert.strictEqual(r.status, 201); assert.strictEqual(r.json.pattern.id, 'PAT-000001');
    assert.strictEqual(seen[0][1], 'sita@example.org');
    assert.deepStrictEqual(audits[0], { pattern_id: 'PAT-000001', version: 1, new_version: true, evidence_id: '5' });
    assert.ok(!JSON.stringify(audits[0]).includes('A then B'));
  });
});

test('POST refuses unknown fields, created_by, sample_refs, bad definitions and bad JSON; no user is 403', async () => {
  let called = 0;
  const save = async () => { called++; return {}; };
  await withApp({ save }, async ({ call }) => {
    for (const b of [{ ...GOOD, created_by: 'x' }, { ...GOOD, evidence: { ...GOOD.evidence, sample_refs: ['Patient/1'] } }, { ...GOOD, evidence: { ...GOOD.evidence, extra: 1 } },
      { ...GOOD, definition: { steps: [el('A')], window: 1 } }, { ...GOOD, title: ' ' }, [], { ...GOOD, evidence: 'x' }]) {
      const r = await call('POST', '/api/patterns', b); assert.strictEqual(r.status, 400, JSON.stringify(b)); assert.strictEqual(r.json.code, 'INVALID');
    }
    assert.strictEqual((await call('POST', '/api/patterns', undefined, '{bad')).json.code, 'BAD_JSON');
    assert.strictEqual(called, 0);
  });
  await withApp({ user: null, save }, async ({ call }) => assert.strictEqual((await call('POST', '/api/patterns', GOOD)).status, 403));
});

test('POST maps a missing pattern to 404, a missing evidence run to 400 and a failure to 500 without leaking the message', async () => {
  const fails = (e) => async () => { throw e; };
  await withApp({ save: fails(new Error('pattern PAT-000009 does not exist')) }, async ({ call }) => assert.strictEqual((await call('POST', '/api/patterns', { ...GOOD, pattern_id: 'PAT-000009' })).status, 404));
  await withApp({ save: fails(Object.assign(new Error('x'), { code: '23503' })) }, async ({ call }) => assert.strictEqual((await call('POST', '/api/patterns', GOOD)).status, 400));
  await withApp({ save: fails(new Error('secret-value-1')) }, async ({ call }) => {
    const r = await call('POST', '/api/patterns', GOOD); assert.strictEqual(r.status, 500); assert.ok(!JSON.stringify(r.json).includes('secret'));
  });
});

test('GET list passes checked filters and audits the count only', async () => {
  const seen = [];
  const list = async (pool, f) => { seen.push(f); return { total: 2, patterns: [{ id: 'PAT-000001' }, { id: 'PAT-000002' }] }; };
  await withApp({ list }, async ({ call, audits }) => {
    const r = await call('GET', '/api/patterns?kind=cascade&limit=10&lifecycle=Draft');
    assert.strictEqual(r.status, 200); assert.strictEqual(r.json.patterns.length, 2); assert.ok(r.json.labels.includes('Draft') && r.json.labels.length === 6);
    assert.deepStrictEqual(seen[0], { kind: 'cascade', limit: 10, lifecycle: 'Draft' });
    assert.deepStrictEqual(audits[0], { count: 2, total: 2 });
    for (const q of ['?bad=1', '?limit=x', '?kind=a&kind=b']) assert.strictEqual((await call('GET', `/api/patterns${q}`)).status, 400, q);
  });
});

test('GET one pattern: found, not found, bad id', async () => {
  const get = async (pool, id) => (id === 'PAT-000001' ? { id, current_version: 2, evidence: [{}, {}], versions: [], lifecycle: { label: 'Draft' } } : null);
  await withApp({ get }, async ({ call, audits }) => {
    const r = await call('GET', '/api/patterns/PAT-000001');
    assert.strictEqual(r.status, 200); assert.strictEqual(r.json.pattern.lifecycle.label, 'Draft');
    assert.deepStrictEqual(audits[0], { pattern_id: 'PAT-000001', version: 2, evidence_runs: 2 });
    assert.strictEqual((await call('GET', '/api/patterns/PAT-000009')).status, 404);
    assert.strictEqual((await call('GET', '/api/patterns/nope')).status, 404);
  });
});

test('no database is 503', async () => {
  await withApp({ pool: null }, async ({ call }) => { assert.strictEqual((await call('GET', '/api/patterns')).status, 503); assert.strictEqual((await call('POST', '/api/patterns', GOOD)).status, 503); });
});

test('works with the real registry on a fake pool (shape of listPatterns and getPattern)', async () => {
  const pool = { query: async (q) => {
    if (q.includes('FROM pa_pattern p JOIN')) return { rows: [{ id: 'PAT-000001', kind: 'hypothesis', created_at: 't', created_by: 'avi', current_version: 1, title: 'T', definition_hash: 'h', evidence_count: 1, evidence_ids: ['4'], stat_status: 'ok' }] };
    if (q.includes('FROM pa_review')) return { rows: [] };
    if (q.includes('FROM pa_pattern WHERE')) return { rows: [{ id: 'PAT-000001', kind: 'hypothesis', created_at: 't', created_by: 'avi', current_version: 1 }] };
    if (q.includes('FROM pa_pattern_version')) return { rows: [{ version: 1, definition: {}, definition_hash: 'h', title: 'T' }] };
    return { rows: [{ id: '4', version: 1, stats: { n: 1 }, stat_status: 'ok' }] };
  } };
  await withApp({ pool, reviews: undefined }, async ({ call }) => {
    const l = await call('GET', '/api/patterns'); assert.strictEqual(l.status, 200); assert.strictEqual(l.json.patterns[0].lifecycle.label, 'Draft');
    const g = await call('GET', '/api/patterns/PAT-000001'); assert.strictEqual(g.status, 200); assert.strictEqual(g.json.pattern.lifecycle.label, 'Draft');
  });
});

// ---- Row D9: registry export ----
const { exportRow, exportCsv, EXPORT_COLUMNS } = require('../patterns-routes');
const { audit: { pure } } = require('../security.js');
const LROW = (n, extra = {}) => ({ id: 'PAT-' + String(n).padStart(6, '0'), kind: 'association', title: 'T' + n, current_version: 1, definition_hash: 'h' + n, created_at: new Date('2026-12-19T08:00:00Z'), created_by: 'sita@example.org', evidence_count: 1,
  lifecycle: { label: 'Draft' }, stat_status: 'supported', ai_status: { state: 'none' }, human_status: { state: 'none' }, stats: { secret: 1 }, definition: { a: 1 }, evidence: [{ x: 1 }], ...extra });
test('D9: export is readable with app:access and audited as pattern.export with format and count only', () => {
  assert.strictEqual(requiredPermission('GET', '/api/patterns/export.json'), 'app:access'); assert.strictEqual(requiredPermission('GET', '/api/patterns/export.csv'), 'app:access');
  for (const f of ['json', 'csv']) assert.strictEqual(pure.classify('GET', `/api/patterns/export.${f}`).action, 'pattern.export');
  assert.strictEqual(pure.classify('GET', '/api/patterns/PAT-000001').action, 'pattern.view');
});
test('D9: exportRow keeps only the named columns; no definition, statistics or evidence', () => {
  const r = exportRow(LROW(1)); assert.deepStrictEqual(Object.keys(r), EXPORT_COLUMNS);
  assert.strictEqual(r.created_at, '2026-12-19T08:00:00.000Z'); assert.ok(!/secret|stats|evidence":/.test(JSON.stringify(r)));
  assert.deepStrictEqual([exportRow({ id: 'P', kind: 'k', lifecycle: {} }).label, exportRow({ id: 'P' }).statistical_status, exportRow({ id: 'P' }).human_status], ['no evidence run', 'none', 'none']);
});
test('D9: JSON export pages through the whole list, applies the filters, refuses limit and offset, and audits counts only', async () => {
  const calls = [];
  const list = async (pool, f) => { calls.push(f); const all = Array.from({ length: 450 }, (_, i) => LROW(i + 1)); return { total: 450, patterns: all.slice(f.offset, f.offset + f.limit) }; };
  await withApp({ list }, async ({ call, audits }) => {
    const r = await call('GET', '/api/patterns/export.json?kind=association&lifecycle=Draft');
    assert.strictEqual(r.status, 200); assert.strictEqual(r.json.count, 450); assert.strictEqual(r.json.patterns.length, 450); assert.strictEqual(r.json.patients_included, false);
    assert.match(r.headers.get('content-disposition'), /^attachment; filename="pattern-registry-\d{4}-\d\d-\d\d\.json"$/); assert.strictEqual(r.headers.get('cache-control'), 'no-store');
    assert.deepStrictEqual(calls.map((c) => [c.offset, c.limit, c.kind, c.lifecycle]), [[0, 200, 'association', 'Draft'], [200, 200, 'association', 'Draft'], [400, 200, 'association', 'Draft']]);
    assert.deepStrictEqual(audits.at(-1), { format: 'json', count: 450 });
    assert.strictEqual((await call('GET', '/api/patterns/export.json?limit=5')).status, 400); assert.strictEqual((await call('GET', '/api/patterns/export.csv?offset=5')).status, 400);
  });
});
test('D9: CSV export has a header and one line per pattern; formula-like titles are defused; commas and quotes are quoted', async () => {
  const list = async () => ({ total: 2, patterns: [LROW(1, { title: '=HYPERLINK("x")' }), LROW(2, { title: 'a, "b"' })] });
  await withApp({ list }, async ({ call, audits }) => {
    const r = await call('GET', '/api/patterns/export.csv');
    assert.strictEqual(r.status, 200); assert.match(r.headers.get('content-type'), /^text\/csv/); assert.match(r.headers.get('content-disposition'), /\.csv"$/);
    const lines = r.text.trimEnd().split('\r\n'); assert.strictEqual(lines.length, 3); assert.strictEqual(lines[0], EXPORT_COLUMNS.join(','));
    assert.ok(lines[1].startsWith('PAT-000001,association,"\'=HYPERLINK(""x"")",1,h1,')); assert.ok(lines[2].includes('"a, ""b"""'));
    assert.deepStrictEqual(audits.at(-1), { format: 'csv', count: 2 });
  });
  assert.strictEqual(exportCsv([], pure.csvCell), EXPORT_COLUMNS.join(',') + '\r\n');
});
test('D9: an empty registry exports an empty list; no database and a failing list are explained', async () => {
  await withApp({ list: async () => ({ total: 0, patterns: [] }) }, async ({ call }) => { const r = await call('GET', '/api/patterns/export.json'); assert.deepStrictEqual([r.json.count, r.json.patterns], [0, []]); });
  await withApp({ pool: null }, async ({ call }) => assert.strictEqual((await call('GET', '/api/patterns/export.csv')).status, 503));
  await withApp({ list: async () => { throw new Error('secret title'); } }, async ({ call }) => { const r = await call('GET', '/api/patterns/export.json'); assert.strictEqual(r.status, 500); assert.ok(!r.text.includes('secret')); });
});
