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

// ---------------------------------------------------------------- row OA2: one case
const { GROUPS, GROUP_CAP, caseSql, groupCase, labOf } = require('../explorer-routes');
const row = (o) => ({ case_id: 'c1', resource: 'Condition', system: 's', code: 'k', display: 'd', t: '2020-01-01', t_end: null, t_kind: 'recorded', t_precision: 'day', value_num: null, unit: null,
  value_code: null, status: null, family: 'condition', ref_low: null, ref_high: null, ref_unit: null, source_flag: null, copies: 1, gender: 'male', birth_date: '1980-01-01', grp: 'conditions', rn: 1, grp_total: 1, total: 1, ...o });

test('case SQL: fixed group words, parameterised, duplicates once, cap per group; bad batch never builds SQL', () => {
  const sql = caseSql('demo');
  assert.ok(/patient = \$1::text/.test(sql) && /rn <= \$2::int/.test(sql) && /PARTITION BY grp/.test(sql));
  assert.ok(/CASE WHEN t IS NULL OR code IS NULL THEN source_ref END/.test(sql), 'a row with no time or code stays apart; others merge');
  assert.throws(() => caseSql('x;drop'), /Invalid batch/);
  assert.deepStrictEqual(GROUPS, ['conditions', 'medications', 'labs', 'procedures', 'encounters', 'allergies', 'other']);
});

test('groupCase: every group present, totals and truncated per group, lab flag and range only on numeric labs', () => {
  const g = groupCase([
    row({ grp: 'conditions', rn: 1, grp_total: 3 }), row({ grp: 'conditions', rn: 2, grp_total: 3, copies: 2 }),
    row({ grp: 'labs', resource: 'Observation', family: 'observation', system: 'http://loinc.org', code: 'x', value_num: '5', unit: 'u', ref_low: '1', ref_high: '4', ref_unit: 'u', grp_total: 2 }),
    row({ grp: 'labs', resource: 'Observation', family: 'observation', value_num: null, value_code: 'pos', rn: 2, grp_total: 2 }),
    row({ grp: 'other', resource: 'Immunization', family: 'immunization' })
  ]);
  assert.deepStrictEqual(g.map((x) => x.group), GROUPS);
  const by = Object.fromEntries(g.map((x) => [x.group, x]));
  assert.deepStrictEqual([by.conditions.total, by.conditions.shown, by.conditions.truncated, by.conditions.items[1].copies], [3, 2, true, 2]);
  assert.deepStrictEqual([by.labs.total, by.labs.shown, by.labs.truncated], [2, 2, false]);
  assert.deepStrictEqual([by.labs.items[0].flag, by.labs.items[0].range], ['high', { low: 1, high: 4, unit: 'u', source: 'source range' }]);
  assert.ok(!('flag' in by.labs.items[1]) && !('flag' in by.conditions.items[0]), 'only a numeric lab is flagged');
  assert.deepStrictEqual([by.medications.total, by.medications.items.length, by.other.items.length], [0, 0, 1]);
  assert.strictEqual(labOf(row({ system: 's', code: 'zz', value_num: '5', unit: 'u' })).flag, 'not judged');
});

test('case route: id and batch checked before any SQL, unknown case 404, a case answers with groups; id is a value', async () => {
  const seen = [];
  const rows = [row({ total: 2, grp_total: 1 }), row({ grp: 'procedures', resource: 'Procedure', family: 'procedure', rn: 1, grp_total: 1, total: 2 })];
  const db = { query: async (sql, params) => { seen.push({ sql, params }); if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] }; return { rows: params[0] === "c'1; DROP" ? rows : [] }; } };
  await withApp(db, async (get) => assert.strictEqual((await get(`/api/explorer/patient?${q({ batch: 'demo', id: 'c1' })}`)).status, 401), {});
  await withApp(null, async (get) => assert.strictEqual((await get(`/api/explorer/patient?${q({ batch: 'demo', id: 'c1' })}`)).status, 503));
  await withApp(db, async (get) => {
    for (const b of [{ batch: 'demo' }, { batch: 'demo', id: '  ' }, { batch: 'demo', id: 'x'.repeat(256) }]) assert.strictEqual((await get(`/api/explorer/patient?${q(b)}`)).json.code, 'BAD_EXPLORER');
    assert.strictEqual((await get('/api/explorer/patient?id=a&id=b&batch=demo')).json.code, 'BAD_EXPLORER');
    assert.strictEqual(seen.length, 0, 'bad input never reaches the database');
    assert.strictEqual((await get(`/api/explorer/patient?${q({ id: 'c1' })}`)).json.code, 'BAD_BATCH');
    assert.strictEqual((await get(`/api/explorer/patient?${q({ batch: 'other', id: 'c1' })}`)).status, 404);
    const none = await get(`/api/explorer/patient?${q({ batch: 'demo', id: 'nobody' })}`);
    assert.deepStrictEqual([none.status, none.json.code], [404, 'NO_CASE']);
    const r = await get(`/api/explorer/patient?${q({ batch: 'demo', id: "c'1; DROP" })}`);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual([r.json.total, r.json.per_group_limit, r.json.groups.map((x) => x.group)], [2, GROUP_CAP, GROUPS]);
    const call = seen.filter((s) => /FROM cce_demo/.test(s.sql)).pop();
    assert.deepStrictEqual(call.params, ["c'1; DROP", GROUP_CAP]);
    assert.ok(!/DROP/.test(call.sql), 'the id is a parameter, never SQL text');
  });
});

test('case route: a database error answers 500 without quoting values; audited as explorer.view', async () => {
  const db = { query: async (sql) => { if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] }; const e = new Error('secret 123'); e.code = '42703'; throw e; } };
  await withApp(db, async (get) => { const r = await get(`/api/explorer/patient?${q({ batch: 'demo', id: 'c1' })}`); assert.deepStrictEqual([r.status, r.json.code], [500, 'EXPLORER_FAILED']); assert.ok(!JSON.stringify(r.json).includes('secret')); });
  const events = [];
  await withApp(fake([]), async (get) => { await get(`/api/explorer/patient?${q({ batch: 'demo', id: 'c1' })}`); await new Promise((r) => setTimeout(r, 50)); }, { AUTH_DISABLED: 'true' }, { async init() {}, async append(e) { events.push(e); } });
  assert.ok(events.some((x) => x.action === 'explorer.view'), 'recorded as explorer.view');
});
