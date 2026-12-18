// Row PP1 tests: GET /api/populations. The PostgreSQL test needs SMOKE_DATABASE_URL (throwaway database).
// Run: node --test test/populations-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');
const { ddlFor, FHIR_TABLES } = require('../fhir-tables');
const { KINDS } = require('../batch-summary');
const { audit } = require('../security.js');
const { viewSql } = require('../cce');

const quiet = { log() {}, warn() {}, error() {} };
const auditStore = { async init() {}, async append() {} };
const url = process.env.SMOKE_DATABASE_URL;

async function withApp(db, fn, env = { AUTH_DISABLED: 'true' }) {
  const app = createApp({ env, auditStore, logger: quiet });
  app.locals.readonly = db;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const get = async (p) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`); return { status: r.status, cc: r.headers.get('cache-control'), json: await r.json() }; };
  try { await fn(get); } finally { srv.close(); }
}

// A database that answers the four kinds of query the route makes. `facts` = { batch: { patients, n, kinds, after } }.
function fakeDb(facts, seen = []) {
  return {
    query: async (sql, params) => {
      seen.push(sql);
      if (sql.includes("relkind = 'v'")) return { rows: Object.keys(facts).filter((b) => !facts[b].noView).map((batch) => ({ batch })) };
      if (sql.includes('pg_class')) return { rows: Object.keys(facts).map((batch) => ({ batch })) };
      if (sql.includes('AS kind,')) return { rows: [{ kind: 'recorded', precision: 'day', n: 3 }, { kind: 'none', precision: 'none', n: 40 }] };
      if (sql.includes('GROUP BY resource')) return { rows: [{ resource: 'Condition', system: 'urn:test', n: 4, patients: 2 }, { resource: 'Observation', system: '', n: 80, patients: 30 }] };
      if (sql.startsWith('SELECT batch, kind, dataset_hash')) return { rows: params[0] === 'demo_2' ? [{ batch: 'demo_2', kind: 'dictionary', dataset_hash: 'ab'.repeat(32), payload: {}, computed_at: '2026-12-03T00:00:00Z' }] : [] };
      if (sql.startsWith('WITH t AS')) {
        const f = facts[params[0]];
        return { rows: FHIR_TABLES.map((t, i) => ({ resource: t.res, n: i < 2 ? f.n : 0, first_at: '2026-12-01T00:00:00Z', last_at: '2026-12-02T00:00:00Z', kinds: f.kinds, computed_at: f.kinds ? '2026-12-03T00:00:00Z' : null, after_import: f.kinds ? f.after : null })) };
      }
      if (sql.includes('count(DISTINCT pid)')) {   // the group's members are the tables named in the query; one patient repeats across them
        const members = [...sql.matchAll(/FROM fhir_patient_([a-z0-9_]+)/g)].map((m) => m[1]);
        return { rows: [{ patients: members.reduce((a, b) => a + facts[b].patients, 0) - 1 }] };
      }
      const batch = /fhir_patient_([a-z0-9_]+)$/.exec(sql)[1];
      return { rows: [{ patients: facts[batch].patients }] };
    }
  };
}

test('signed out is refused; no database is 503', async () => {
  await withApp(fakeDb({}), async (get) => assert.strictEqual((await get('/api/populations')).status, 401), {});
  await withApp(null, async (get) => {
    const r = await get('/api/populations');
    assert.deepStrictEqual([r.status, r.json.code], [503, 'NO_DATABASE']);
  });
});

test('one entry per batch and per group of 2 or more; counts under 5 are "<5"; nothing is cached', async () => {
  const facts = { demo_1: { patients: 3, n: 3, kinds: KINDS.length, after: true }, demo_2: { patients: 40, n: 50, kinds: 1, after: true }, solo: { patients: 7, n: 9, kinds: 0 } };
  await withApp(fakeDb(facts), async (get) => {
    const r = await get('/api/populations');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.cc, 'no-store');
    const by = Object.fromEntries(r.json.populations.map((p) => [p.key, p]));
    assert.deepStrictEqual(Object.keys(by).sort(), ['batch:demo_1', 'batch:demo_2', 'batch:solo', 'group:demo']);   // no group for the single batch "solo"
    assert.deepStrictEqual([by['batch:demo_1'].patients, by['batch:demo_1'].resources.Patient, by['batch:demo_1'].resources.Observation], ['<5', '<5', '<5']);
    assert.deepStrictEqual([by['batch:demo_2'].patients, by['batch:demo_2'].resources.Patient], [40, 50]);
    assert.deepStrictEqual([by['batch:demo_1'].summary.state, by['batch:demo_2'].summary.state, by['batch:solo'].summary.state], ['fresh', 'stale', 'none']);
    assert.strictEqual(by['batch:solo'].summary.computed_at, null);
    assert.deepStrictEqual([by['group:demo'].batches, by['group:demo'].patients, by['group:demo'].resources.Patient, by['group:demo'].summary.state], [2, 42, 53, 'stale']);
    assert.strictEqual(by['batch:demo_1'].imported.first, '2026-12-01T00:00:00.000Z');
  });
});

test('reserved EMR batches are not listed; a bad catalog name never reaches SQL text', async () => {
  const seen = [];
  const facts = { emr: { patients: 9, n: 9, kinds: 0 }, ok: { patients: 6, n: 6, kinds: 0 }, 'x;drop': { patients: 1, n: 1, kinds: 0 } };
  await withApp(fakeDb(facts, seen), async (get) => {
    const keys = (await get('/api/populations')).json.populations.map((p) => p.key);
    assert.deepStrictEqual(keys, ['batch:ok']);
    assert.ok(!seen.join('\n').includes('x;drop') && !/fhir_patient_emr/.test(seen.join('\n')));
  });
});

test('details: masked counts, code systems, time kinds, stored hash; usage is reported as not recorded', async () => {
  const seen = [];
  const facts = { demo_1: { patients: 3, n: 3, kinds: KINDS.length, after: true }, demo_2: { patients: 40, n: 50, kinds: 1, after: true, noView: true }, solo: { patients: 7, n: 9, kinds: 0 } };
  await withApp(fakeDb(facts, seen), async (get) => {
    const g = await get('/api/populations/group:demo');
    assert.strictEqual(g.status, 200);
    assert.strictEqual(g.cc, 'no-store');
    const d = g.json;
    assert.deepStrictEqual([d.key, d.members, d.patients, d.elements], ['group:demo', ['demo_1', 'demo_2'], 42, { views: 1, batches: 2 }]);
    assert.deepStrictEqual(d.code_systems, [{ resource: 'Condition', system: 'urn:test', count: '<5', patients: '<5' }, { resource: 'Observation', system: '', count: 80, patients: 30 }]);
    assert.deepStrictEqual(d.time_kinds, [{ kind: 'recorded', precision: 'day', count: '<5' }, { kind: 'none', precision: 'none', count: 40 }]);
    assert.deepStrictEqual(d.datasets.map((x) => [x.batch, x.hash && x.hash.length]), [['demo_1', null], ['demo_2', 64]]);
    assert.deepStrictEqual([d.used_by.recorded, d.used_by.runs], [false, null]);
    assert.ok(!seen.join('\n').includes('cce_demo_2'), 'a batch without a view is not queried');
    const b = (await get('/api/populations/batch:solo')).json;
    assert.deepStrictEqual([b.key, b.members, b.elements.views], ['batch:solo', ['solo'], 1]);
  });
});

test('details: a bad, non-canonical, unknown or reserved key is refused before any SQL on its name', async () => {
  const seen = [];
  await withApp(fakeDb({ solo: { patients: 7, n: 9, kinds: 0 }, emr: { patients: 1, n: 1, kinds: 0 } }, seen), async (get) => {
    for (const k of ['solo', 'batch:Solo', 'group:a%20b', 'batch:x%3Bdrop', 'batch:', 'group:']) assert.deepStrictEqual([k, (await get(`/api/populations/${k}`)).status], [k, 400]);
    for (const k of ['batch:nope', 'group:solo', 'batch:emr', 'group:emr']) assert.deepStrictEqual([k, (await get(`/api/populations/${k}`)).status], [k, 404]);
    assert.ok(!/nope|drop|fhir_patient_emr/.test(seen.join('\n')));
  });
  await withApp(null, async (get) => assert.strictEqual((await get('/api/populations/batch:solo')).status, 503));
});

test('a database error is a 500 that quotes no record value', async () => {
  const db = { query: async () => { const e = new Error('invalid input: patient p-123 value 4.2'); e.code = '22P02'; throw e; } };
  await withApp(db, async (get) => {
    const r = await get('/api/populations');
    assert.deepStrictEqual([r.status, r.json.code, r.json.db_code], [500, 'POPULATIONS_FAILED', '22P02']);
    assert.ok(!JSON.stringify(r.json).includes('p-123'));
  });
});

test('the request is audited as population.list in the data category', () => {
  for (const p of ['/api/populations', '/api/populations/']) {
    const c = audit.pure.classify('GET', p);
    assert.deepStrictEqual([c.action, c.category], ['population.list', 'data'], p);
  }
  const v = audit.pure.classify('GET', '/api/populations/group:demo');
  assert.deepStrictEqual([v.action, v.category, v.target], ['population.view', 'data', 'group:demo']);
});

test('counts, groups, masking and summary state on PostgreSQL', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const base = `popt${process.pid}`, one = `${base}_1`, two = `${base}_2`;
  const db = new Client({ connectionString: url });
  await db.connect();
  const clean = async () => {
    await db.query('DELETE FROM batch_summary WHERE batch = ANY($1)', [[one, two]]).catch(() => {});
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1 OR tablename LIKE $2', [`%\\_${one}`, `%\\_${two}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
  };
  try {
    require('../batch-summary').register({ register() {} });
    await db.query(require('../batch-summary').STATEMENTS[0]);
    for (const b of [one, two]) for (const sql of ddlFor(b)) await db.query(sql);
    const add = (b, n, offset) => Promise.all(Array.from({ length: n }, (_, i) => db.query(`INSERT INTO fhir_patient_${b} (fhir_resource_id, patient_id) VALUES ($1, $2)`, [`${b}-${i}`, `p${i + offset}`])));
    await add(one, 3, 0);          // 3 patients: masked
    await add(two, 6, 2);          // p2..p7: p2 repeats from batch one
    await db.query(`INSERT INTO batch_summary (batch, kind, dataset_hash, payload) SELECT $1, k, repeat('a', 64), '{}'::jsonb FROM unnest($2::text[]) k`, [two, KINDS]);
    const code = { code: { coding: [{ system: 'urn:test', code: 'x1', display: 'Test item' }] }, onsetDateTime: '2020-01-02' };
    await db.query(`INSERT INTO fhir_diagnosis_${one} (fhir_resource_id, patient_id, json_content) VALUES ('c1', 'p0', $1)`, [JSON.stringify(code)]);
    for (const b of [one, two]) await db.query(viewSql(b));
    await withApp(db, async (get) => {
      const d = (await get(`/api/populations/group:${base}`)).json;
      assert.deepStrictEqual([d.members, d.elements, d.patients], [[one, two], { views: 2, batches: 2 }, 8]);
      assert.deepStrictEqual(d.code_systems, [{ resource: 'Condition', system: 'urn:test', count: '<5', patients: '<5' }]);
      assert.ok(d.time_kinds.some((k) => k.precision === 'day'));
      assert.deepStrictEqual(d.datasets.map((x) => [x.batch, x.hash]), [[one, null], [two, 'a'.repeat(64)]]);
      assert.strictEqual((await get(`/api/populations/batch:${base}_9`)).status, 404);
      assert.ok(!JSON.stringify(d).includes('"p0"'), 'no patient ids');
    });
    await withApp(db, async (get) => {
      const by = Object.fromEntries((await get('/api/populations')).json.populations.filter((p) => p.name.startsWith(base)).map((p) => [p.key, p]));
      assert.deepStrictEqual([by[`batch:${one}`].patients, by[`batch:${one}`].summary.state], ['<5', 'none']);
      assert.deepStrictEqual([by[`batch:${two}`].patients, by[`batch:${two}`].resources.Patient, by[`batch:${two}`].summary.state], [6, 6, 'fresh']);
      assert.deepStrictEqual([by[`group:${base}`].patients, by[`group:${base}`].resources.Patient, by[`group:${base}`].summary.state], [8, 9, 'stale']);   // p2 counted once
      assert.ok(!JSON.stringify(by).includes('"p1"'), 'no patient ids');
    });
  } finally {
    await clean();
    await db.end();
  }
});
