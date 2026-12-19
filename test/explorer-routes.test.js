// Row OA1: GET /api/explorer/patients. No database needed (a stand-in answers the queries). Run: node --test test/explorer-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');
const { audit } = require('../security.js');
const { SORTS, PAGE_MIN, PAGE_MAX, likeOf, patientsSql, totalSql } = require('../explorer-routes');

const quiet = { log() {}, warn() {}, error() {} };
const auditStore = { async init() {}, async append() {} };
const q = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

async function withApp(db, fn, env = { AUTH_DISABLED: 'true' }, store = auditStore) {
  const app = createApp({ env, auditStore: store, logger: quiet });
  app.locals.readonly = db;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const get = async (p) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`); return { status: r.status, json: await r.json() }; };
  try { await fn(get); } finally { srv.close(); }
}
const fake = (pageRows, totalRow) => {
  const seen = [];
  return { seen, query: async (sql, params) => { seen.push({ sql, params }); if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] }; if (/count\(DISTINCT patient\)/.test(sql)) return { rows: [totalRow || { total: 0 }] }; return { rows: pageRows }; } };
};

test('likeOf escapes wildcard characters; sort names are fixed fragments; bad batch or sort never builds SQL', () => {
  assert.strictEqual(likeOf('a%b_c\\d'), '%a\\%b\\_c\\\\d%');
  for (const s of Object.keys(SORTS)) assert.ok(patientsSql('demo', s).includes(SORTS[s]));
  assert.throws(() => patientsSql('demo', 'case_id; drop table x'), /Invalid sort/);
  assert.throws(() => patientsSql('demo', 'toString'), /Invalid sort/);
  assert.throws(() => patientsSql('x;drop', 'case_id'), /Invalid batch/);
  assert.throws(() => totalSql('x;drop'), /Invalid batch/);
});

test('explorer route: signed out 401, no database 503, bad input 400 before any SQL, unknown or bad batch refused', async () => {
  const db = fake([]);
  await withApp(db, async (get) => assert.strictEqual((await get(`/api/explorer/patients?${q({ batch: 'demo' })}`)).status, 401), {});
  await withApp(null, async (get) => assert.strictEqual((await get(`/api/explorer/patients?${q({ batch: 'demo' })}`)).status, 503));
  await withApp(db, async (get) => {
    const bad = [
      { batch: 'demo', limit: '24' }, { batch: 'demo', limit: String(PAGE_MAX + 1) }, { batch: 'demo', limit: 'x' }, { batch: 'demo', offset: '-1' }, { batch: 'demo', offset: '1.5' },
      { batch: 'demo', sort: 'nope' }, { batch: 'demo', sort: 'constructor' }, { batch: 'demo', q: 'x'.repeat(101) }, { batch: 'demo', element: 'y'.repeat(101) }
    ];
    for (const b of bad) {
      const r = await get(`/api/explorer/patients?${q(b)}`);
      assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_EXPLORER'], JSON.stringify(b));
    }
    assert.strictEqual((await get('/api/explorer/patients?q=a&q=b&batch=demo')).json.code, 'BAD_EXPLORER');
    assert.strictEqual(db.seen.length, 0, 'bad input never reaches the database');
    assert.strictEqual((await get('/api/explorer/patients')).json.code, 'BAD_BATCH');
    assert.strictEqual((await get(`/api/explorer/patients?${q({ batch: 'x;drop' })}`)).json.code, 'BAD_BATCH');
    assert.strictEqual((await get(`/api/explorer/patients?${q({ batch: 'other' })}`)).status, 404);
  });
});

test('explorer route: a page with total, counts per resource, paging, and values (not SQL text) for the search', async () => {
  const rows = [{ case_id: 'c1', points: 5, by_resource: { Condition: 2, Observation: 3 }, total: 60 }, { case_id: 'c2', points: 1, by_resource: { Encounter: 1 }, total: 60 }];
  const db = fake(rows);
  await withApp(db, async (get) => {
    const r = await get(`/api/explorer/patients?${q({ batch: 'demo', q: " c'1%; DROP TABLE x ", element: 'E11', sort: 'points_desc', limit: '25', offset: '25' })}`);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual([r.json.total, r.json.has_more, r.json.offset, r.json.limit, r.json.sort, r.json.counts_are], [60, true, 25, 25, 'points_desc', 'rows']);
    assert.deepStrictEqual(r.json.patients[0], { case_id: 'c1', points: 5, by_resource: { Condition: 2, Observation: 3 } });
    const page = db.seen.find((s) => /OFFSET/.test(s.sql));
    assert.deepStrictEqual(page.params, ["%c'1\\%; DROP TABLE x%", '%E11%', 25, 25]);
    assert.ok(!/DROP TABLE|E11/.test(page.sql), 'search text is a parameter, never SQL text');
    assert.ok(/points DESC/.test(page.sql));
    const last = await get(`/api/explorer/patients?${q({ batch: 'demo', offset: '58' })}`);
    assert.strictEqual(last.json.has_more, false);
  });
});

test('explorer route: a page past the end still says the total; an empty batch says 0', async () => {
  const db = fake([], { total: 7 });
  await withApp(db, async (get) => {
    const r = await get(`/api/explorer/patients?${q({ batch: 'demo', offset: '100' })}`);
    assert.deepStrictEqual([r.json.total, r.json.has_more, r.json.patients.length], [7, false, 0]);
    const none = await get(`/api/explorer/patients?${q({ batch: 'demo' })}`);
    assert.deepStrictEqual([none.json.total, none.json.patients.length], [0, 0]);
  });
});

test('explorer route: a database error answers 500 without quoting values', async () => {
  const db = { query: async (sql) => { if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] }; const e = new Error('secret value 123'); e.code = '42P01'; throw e; } };
  await withApp(db, async (get) => {
    const r = await get(`/api/explorer/patients?${q({ batch: 'demo' })}`);
    assert.deepStrictEqual([r.status, r.json.code], [500, 'EXPLORER_FAILED']);
    assert.ok(!JSON.stringify(r.json).includes('secret'));
  });
});

test('explorer route is audited as explorer.view with its query string', async () => {
  const events = [];
  const store = { async init() {}, async append(e) { events.push(e); } };
  await withApp(fake([]), async (get) => { await get(`/api/explorer/patients?${q({ batch: 'demo', q: 'c1' })}`); await new Promise((r) => setTimeout(r, 50)); }, { AUTH_DISABLED: 'true' }, store);
  const e = events.find((x) => x.action === 'explorer.view');
  assert.ok(e, 'an explorer.view event was recorded');
  assert.ok(JSON.stringify(e).includes('c1'), 'the query string is kept');
});
