// Row B8b tests: element dictionary routes. The PostgreSQL test needs SMOKE_DATABASE_URL (throwaway database).
// Run: node --test test/elements-routes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');
const { ddlFor } = require('../fhir-tables');
const { viewSql } = require('../cce');

const quiet = { log() {}, warn() {}, error() {} };
const auditStore = { async init() {}, async append() {} };
const url = process.env.SMOKE_DATABASE_URL;

async function withApp(db, fn, env = { AUTH_DISABLED: 'true' }) {
  const app = createApp({ env, auditStore, logger: quiet });
  app.locals.readonly = db;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const get = async (p) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`); return { status: r.status, json: await r.json() }; };
  try { await fn(get); } finally { srv.close(); }
}

test('signed out is refused; no database is 503; a bad or unknown batch never reaches SQL text', async () => {
  const seen = [];
  const db = { query: async (sql) => { seen.push(sql); return { rows: [{ batch: 'demo' }] }; } };
  await withApp(db, async (get) => assert.strictEqual((await get('/api/elements?batch=demo')).status, 401), {});
  await withApp(null, async (get) => assert.strictEqual((await get('/api/elements/batches')).status, 503));
  await withApp(db, async (get) => {
    assert.strictEqual((await get('/api/elements?batch=x%3Bdrop&parts=dictionary')).status, 400);
    assert.strictEqual((await get('/api/elements?batch=a&batch=b&parts=dictionary')).status, 400);
    assert.strictEqual(seen.length, 0);
    assert.strictEqual((await get('/api/elements?batch=other&parts=dictionary')).status, 404);
    assert.ok(!seen.join().includes('cce_other'));
  });
});

test('dictionary counts, time kinds, precision and missingness on PostgreSQL', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `elemtest_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    const code = { code: { coding: [{ system: 'urn:test', code: 'x1', display: 'Test item' }] } };
    for (const [id, patient, onset] of [['c1', 'p1', '2020-01-02'], ['c2', 'p1', '2021'], ['c3', 'p2', null]]) {
      await db.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, $2, $3)`,
        [id, patient, JSON.stringify({ ...code, ...(onset && { onsetDateTime: onset }) })]);
    }
    await db.query(viewSql(batch));
    await withApp(db, async (get) => {
      assert.ok((await get('/api/elements/batches')).json.batches.includes(batch));
      const r = (await get(`/api/elements?batch=${batch}&parts=dictionary`)).json;
      const mr = (await get(`/api/elements/missingness?batch=${batch}`)).json;
      const [e] = r.elements;
      assert.deepStrictEqual([r.elements.length, e.resource, e.system, e.code, e.display, e.count, e.patients, r.truncated],
        [1, 'Condition', 'urn:test', 'x1', 'Test item', 3, 2, false]);
      assert.strictEqual(e.time_kinds.length, 1);
      assert.deepStrictEqual(e.precisions.sort(), ['day', 'year']);
      assert.deepStrictEqual([mr.missingness[0].total, mr.missingness[0].no_time], [3, 1]);
      assert.ok(!JSON.stringify(r).includes('"p1"'), 'no patient ids');
    });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});

// Row PF3: the answer in parts.
const LOINC = 'http://loinc.org';
test('parts: dictionary alone sends one data query; labs and missingness are their own routes; bad input never reaches SQL', async () => {
  const seen = [];
  const db = { query: async (sql) => { seen.push(sql); return /pg_class/.test(sql) ? { rows: [{ batch: 'demo' }] } : { rows: [] }; } };
  await withApp(db, async (get) => assert.strictEqual((await get('/api/elements/labs?batch=demo')).status, 401), {});
  await withApp(db, async (get) => assert.strictEqual((await get('/api/elements/missingness?batch=demo')).status, 401), {});
  await withApp(db, async (get) => {
    const r = await get('/api/elements?batch=demo&parts=dictionary');
    assert.deepStrictEqual([r.status, r.json.parts, r.json.elements, r.json.truncated, 'missingness' in r.json, 'demo_range_note' in r.json, r.json.cached, r.json.computed_at], [200, ['dictionary'], [], false, false, false, false, null]);
    assert.strictEqual(seen.filter((s) => !/pg_class|md5\(|batch_summary/.test(s)).length, 1, 'only the dictionary query (besides the hash and summary lookups)');
    seen.length = 0;
    assert.strictEqual((await get('/api/elements?batch=demo&parts=labs')).json.code, 'BAD_PARTS');
    assert.strictEqual((await get('/api/elements?batch=demo&parts=dictionary&parts=labs')).json.code, 'BAD_PARTS');
    for (const p of ['labs', 'missingness']) {
      assert.strictEqual((await get(`/api/elements/${p}?batch=x%3Bdrop`)).json.code, 'BAD_BATCH');
      assert.strictEqual((await get(`/api/elements/${p}?batch=other`)).status, 404);
    }
    assert.ok(seen.every((s) => /pg_class/.test(s)) && !seen.join().includes('cce_other'));
    seen.length = 0;
    const l = (await get('/api/elements/labs?batch=demo')).json, m = (await get('/api/elements/missingness?batch=demo')).json;
    assert.deepStrictEqual([l.success, l.labs, typeof l.demo_range_note, m.success, m.missingness], [true, [], 'string', true, []]);
    // PF5c: parts is required; there is no whole answer any more, and a bad request never reaches SQL
    seen.length = 0;
    for (const q of ['', '&parts=', '&parts=labs']) {
      const r = await get(`/api/elements?batch=demo${q}`);
      assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_PARTS'], q);
    }
    assert.strictEqual(seen.length, 0);
  });
});

test('the parts carry the right values on PostgreSQL', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `elemparts_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    await db.query(`INSERT INTO fhir_patient_${batch} (fhir_resource_id, patient_id, gender, birth_date) VALUES ('p1', 'p1', 'male', '1980-01-01')`);
    const obs = (code, value, unit) => ({ code: { coding: [{ system: LOINC, code, display: code }] }, valueQuantity: { value, unit }, effectiveDateTime: '2020-01-01' });
    for (const [id, res] of [['o1', obs('718-7', 12.5, 'g/dL')], ['o2', obs('718-7', 20, 'g/dL')], ['o3', obs('2951-2', 150, 'mmol/L')]]) {
      await db.query(`INSERT INTO fhir_observation_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, 'p1', $2)`, [id, JSON.stringify(res)]);
    }
    await db.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ('c1', 'p1', $1)`, [JSON.stringify({ code: { coding: [{ system: 'urn:test', code: 'x1' }] }, onsetDateTime: '2020-01-02' })]);
    await db.query(viewSql(batch));
    await withApp(db, async (get) => {
      const d = (await get(`/api/elements?batch=${batch}&parts=dictionary`)).json;
      const l = (await get(`/api/elements/labs?batch=${batch}`)).json, m = (await get(`/api/elements/missingness?batch=${batch}`)).json;
      // PF5c: check the values of each part, not a whole answer
      const byCode = Object.fromEntries(d.elements.map((e) => [e.code, e]));
      assert.deepStrictEqual(Object.keys(byCode).sort(), ['2951-2', '718-7', 'x1']);
      assert.deepStrictEqual([byCode['718-7'].resource, byCode['718-7'].count, byCode['718-7'].patients], ['Observation', 2, 1]);
      assert.deepStrictEqual([byCode.x1.resource, byCode.x1.count], ['Condition', 1]);
      assert.ok(!('flags' in byCode['718-7']), 'the dictionary part carries no lab flags');
      assert.deepStrictEqual(l.labs.map((x) => x.code).sort(), ['2951-2', '718-7']);
      assert.strictEqual(l.labs.find((x) => x.code === '718-7').flags && Object.values(l.labs.find((x) => x.code === '718-7').flags).reduce((a, b) => a + b, 0), 2);
      assert.ok(l.labs.every((x) => x.flags && x.range_sources));
      const tot = Object.fromEntries(m.missingness.map((x) => [x.resource, x.total]));
      assert.deepStrictEqual([tot.Observation, tot.Condition], [3, 1]);
      assert.ok(!JSON.stringify([d, l, m]).includes('"p1"'), 'no patient ids');
    });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});

// Row PF9: a part comes from its stored summary only when the summary's hash is the current one; else live.
function summaryDb({ storedHash, h = 'aa', live }) {
  const log = { live: [], summaryReads: 0 };
  return { log, db: { query: async (sql, p) => {
    if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] };
    if (/md5\(/.test(sql)) return { rows: [{ id: 'r1', h }] };
    if (/FROM batch_summary/.test(sql)) {
      log.summaryReads++;
      const payload = { dictionary: { elements: [{ resource: 'Condition', system: 's', code: 'S', display: 'from summary', count: 1, patients: 1, time_kinds: [], precisions: [] }], truncated: false },
        lab_flags: { labs: [{ resource: 'Observation', system: 's', code: 'L', flags: { high: 1 }, range_sources: { 'demo default': 1 } }] }, missingness: { missingness: [{ resource: 'Condition', total: 9, no_time: 0, no_code: 0, numeric_values: 0, no_unit: 0 }] } }[p[1]];
      return { rows: [{ batch: 'demo', kind: p[1], dataset_hash: storedHash, payload, computed_at: new Date('2026-12-18T00:00:00Z') }] };
    }
    log.live.push(sql); return { rows: live || [] };
  } } };
}

test('PF9: a current summary answers all three parts with no data query, and says cached and computed_at', async () => {
  const { datasetVersion } = require('../cce-quality');
  const { hash } = await datasetVersion(summaryDb({ h: 'aa' }).db, 'demo');
  const { db, log } = summaryDb({ storedHash: hash, h: 'aa' });
  await withApp(db, async (get) => {
    const d = (await get('/api/elements?batch=demo&parts=dictionary')).json, l = (await get('/api/elements/labs?batch=demo')).json, m = (await get('/api/elements/missingness?batch=demo')).json;
    assert.deepStrictEqual([d.elements[0].display, l.labs[0].code, m.missingness[0].total], ['from summary', 'L', 9]);
    for (const r of [d, l, m]) assert.deepStrictEqual([r.cached, r.computed_at], [true, '2026-12-18T00:00:00.000Z']);
    assert.strictEqual(typeof l.demo_range_note, 'string');
    assert.strictEqual(d.truncated, false);
  });
  assert.ok(!log.live.some((s) => /GROUP BY|jsonb_build_object/.test(s)), 'no data query ran');
});

test('PF9: a summary for another dataset hash is never served: the live query answers', async () => {
  const { db, log } = summaryDb({ storedHash: 'f'.repeat(64), h: 'aa', live: [] });
  await withApp(db, async (get) => {
    for (const p of ['/api/elements?batch=demo&parts=dictionary', '/api/elements/labs?batch=demo', '/api/elements/missingness?batch=demo']) {
      const r = (await get(p)).json;
      assert.deepStrictEqual([r.success, r.cached, r.computed_at], [true, false, null], p);
      assert.ok(!JSON.stringify(r).includes('from summary') && !JSON.stringify(r).includes('"L"'), p);
    }
  });
  assert.ok(log.live.some((s) => /GROUP BY resource, system, code/.test(s)) && log.live.some((s) => /GROUP BY resource ORDER/.test(s)) && log.live.some((s) => /jsonb_build_object/.test(s)));
});

test('PF9: a summary that cannot be read falls back to the live answer', async () => {
  const warned = [];
  const app = createApp({ env: { AUTH_DISABLED: 'true' }, auditStore, logger: { log() {}, warn: (...a) => warned.push(a.join(' ')), error() {} } });
  app.locals.readonly = { query: async (sql) => { if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] }; if (/FROM batch_summary/.test(sql)) throw Object.assign(new Error('relation "batch_summary" does not exist with SECRET'), { code: '42P01' }); return { rows: [] }; } };
  const srv = app.listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r));
  try {
    const r = await (await fetch(`http://127.0.0.1:${srv.address().port}/api/elements/missingness?batch=demo`)).json();
    assert.deepStrictEqual([r.success, r.cached, r.missingness], [true, false, []]);
  } finally { srv.close(); }
  assert.ok(warned.some((w) => /42P01/.test(w)) && !warned.join().includes('SECRET'), 'only the error code is logged');
});

test('PF9: PostgreSQL: the routes answer the same cached and live; a change makes the summary stale at once', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const { createSchema } = require('../schema');
  const B = require('../batch-summary');
  const batch = `pf9_${process.pid}`, pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS batch_summary');
    await B.register(createSchema()).run(pool);
    for (const sql of ddlFor(batch)) await pool.query(sql);
    await pool.query(`INSERT INTO fhir_patient_${batch} (fhir_resource_id, patient_id, gender, birth_date) VALUES ('p1', 'p1', 'male', '1980-01-01')`);
    const obs = (value) => JSON.stringify({ code: { coding: [{ system: LOINC, code: '718-7', display: 'Hb' }] }, valueQuantity: { value, unit: 'g/dL' }, effectiveDateTime: '2020-01-01' });
    await pool.query(`INSERT INTO fhir_observation_${batch} (fhir_resource_id, patient_id, json_content) VALUES ('o1', 'p1', $1)`, [obs(12.5)]);
    await pool.query(viewSql(batch));
    await withApp(pool, async (get) => {
      const paths = [`/api/elements?batch=${batch}&parts=dictionary`, `/api/elements/labs?batch=${batch}`, `/api/elements/missingness?batch=${batch}`];
      const live = []; for (const p of paths) live.push((await get(p)).json);
      assert.ok(live.every((r) => r.cached === false && r.computed_at === null));
      await B.refresh(pool, pool, batch);
      const cached = []; for (const p of paths) cached.push((await get(p)).json);
      assert.ok(cached.every((r) => r.cached === true && typeof r.computed_at === 'string'));
      const strip = ({ cached: c, computed_at: t, ...rest }) => rest;
      assert.deepStrictEqual(cached.map(strip), live.map(strip));                   // same answer, cached or live
      await pool.query(`INSERT INTO fhir_observation_${batch} (fhir_resource_id, patient_id, json_content) VALUES ('o2', 'p1', $1)`, [obs(20)]);
      const after = (await get(paths[0])).json;
      assert.strictEqual(after.cached, false);                                       // the summary is stale: live
      assert.strictEqual(after.elements[0].count, 2);
    });
  } finally {
    await pool.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await pool.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await pool.query(`DROP TABLE ${r.tablename} CASCADE`);
    await pool.query('DROP TABLE IF EXISTS batch_summary');
    await pool.end();
  }
});

// Drill-down: case ids of one or more elements.
test('cases: bad input never reaches SQL; elements travel as values; pages say has_more', async () => {
  const seen = [];
  const db = { query: async (sql, params) => {
    seen.push({ sql, params });
    if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] };
    return { rows: [{ case_id: 'p1' }, { case_id: 'p2' }, { case_id: 'p3' }] };
  } };
  await withApp(db, async (get) => {
    const base = '/api/elements/cases?batch=demo';
    const one = `${base}&resource=Condition&system=urn%3At&code=x1`;
    const list = (a) => `&elements=${encodeURIComponent(JSON.stringify(a))}`;
    const E = (c) => ({ resource: 'Condition', system: 'urn:t', code: c });
    assert.strictEqual((await get(`${base}&system=s&code=c`)).status, 400);          // no resource
    assert.strictEqual((await get(`${one}&limit=501`)).status, 400);
    assert.strictEqual((await get(`${one}&limit=0`)).status, 400);
    assert.strictEqual((await get(`${one}&offset=-1`)).status, 400);
    assert.strictEqual((await get(`${one}&match=most`)).status, 400);
    assert.strictEqual((await get(`${base}&elements=notjson`)).status, 400);
    assert.strictEqual((await get(`${base}${list([])}`)).status, 400);
    assert.strictEqual((await get(`${base}${list([{ resource: 'R', system: 's' }])}`)).status, 400);
    assert.strictEqual((await get(`${base}${list(Array.from({ length: 21 }, (_, i) => E('c' + i)))}`)).status, 400);
    assert.strictEqual((await get('/api/elements/cases?batch=x%3Bdrop&resource=R&system=s&code=c')).status, 400);
    assert.strictEqual((await get('/api/elements/cases?batch=other&resource=R&system=s&code=c')).status, 404);
    assert.ok(!seen.some((q) => /cce_x|cce_other/.test(q.sql)));
    const r = await get(`${one}&limit=2&offset=4`);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual([r.json.cases, r.json.has_more, r.json.offset, r.json.limit, r.json.match], [['p1', 'p2'], true, 4, 2, 'all']);
    const q = seen[seen.length - 1];
    assert.deepStrictEqual(q.params, [['Condition'], ['urn:t'], ['x1'], 3, 4, 1]);
    assert.ok(!q.sql.includes('x1') && !q.sql.includes('urn:t'));
    // several elements: all needs every one (duplicates count once), any needs one
    const many = list([E('a'), E('b'), E('a')]);
    await get(`${base}${many}`);
    assert.deepStrictEqual(seen[seen.length - 1].params, [['Condition', 'Condition'], ['urn:t', 'urn:t'], ['a', 'b'], 101, 0, 2]);
    await get(`${base}${many}&match=any`);
    assert.strictEqual(seen[seen.length - 1].params[5], 1);
  });
});

test('cases on PostgreSQL: distinct case ids of the clicked element only', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `casetest_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    const mk = (c) => JSON.stringify({ code: { coding: [{ system: 'urn:test', code: c }] }, onsetDateTime: '2020-01-02' });
    for (const [id, patient, c] of [['c1', 'p2', 'x1'], ['c2', 'p1', 'x1'], ['c3', 'p1', 'x1'], ['c4', 'p3', 'y1'], ['c5', 'p1', 'y1']]) {
      await db.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, $2, $3)`, [id, patient, mk(c)]);
    }
    await db.query(viewSql(batch));
    await withApp(db, async (get) => {
      const r = (await get(`/api/elements/cases?batch=${batch}&resource=Condition&system=urn%3Atest&code=x1`)).json;
      assert.deepStrictEqual([r.cases, r.has_more], [['p1', 'p2'], false]);
      const both = encodeURIComponent(JSON.stringify([{ resource: 'Condition', system: 'urn:test', code: 'x1' }, { resource: 'Condition', system: 'urn:test', code: 'y1' }]));
      assert.deepStrictEqual((await get(`/api/elements/cases?batch=${batch}&elements=${both}`)).json.cases, ['p1']);                    // all: only p1 has both
      assert.deepStrictEqual((await get(`/api/elements/cases?batch=${batch}&elements=${both}&match=any`)).json.cases, ['p1', 'p2', 'p3']);   // any
    });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});

// Cascade examples built from the batch itself.
test('cascade-examples: bad batch never reaches SQL; no pair of 5 patients means no examples', async () => {
  const seen = [];
  const db = { query: async (sql) => { seen.push(sql); return { rows: /pg_class/.test(sql) ? [{ batch: 'demo' }] : [] }; } };
  await withApp(db, async (get) => {
    assert.strictEqual((await get('/api/elements/cascade-examples?batch=x%3Bdrop')).status, 400);
    assert.strictEqual((await get('/api/elements/cascade-examples?batch=other')).status, 404);
    assert.ok(!seen.some((q) => /cce_x|cce_other/.test(q)));
    const r = await get('/api/elements/cascade-examples?batch=demo');
    assert.deepStrictEqual([r.status, r.json.examples], [200, []]);
  });
});

test('cascade-examples on PostgreSQL: planted pairs, a third step and a cohort; every example is a valid hypothesis', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const { validateHypothesis } = require('../cascade-def');
  const batch = `exa_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    const mk = (c, d) => JSON.stringify({ code: { coding: [{ system: 'urn:test', code: c, display: c.toUpperCase() }] }, onsetDateTime: d });
    let id = 0;
    const add = (p, c, d) => db.query(`INSERT INTO fhir_diagnosis_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, $2, $3)`, [`r${++id}`, p, mk(c, d)]);
    for (let i = 1; i <= 8; i++) {          // 8 patients: a, then b 10 days later
      await add(`p${i}`, 'a1', '2020-01-01'); await add(`p${i}`, 'b1', '2020-01-11');
      if (i <= 6) await add(`p${i}`, 'c1', '2020-03-01');    // 6 of them: a third step
      if (i <= 6) await add(`p${i}`, 'w1', '2019-06-01');    // the same 6 also have w1
    }
    await add('p9', 'b1', '2020-01-01'); await add('p9', 'a1', '2020-02-01');   // one patient in the other order
    await db.query(viewSql(batch));
    await withApp(db, async (get) => {
      const r = (await get(`/api/elements/cascade-examples?batch=${batch}`)).json;
      const by = Object.fromEntries(r.examples.map((e) => [e.id, e]));
      assert.ok(by['common-pair'] && by['quick-follow-up'] && by['three-steps'] && by['with-cohort'], Object.keys(by).join());
      for (const e of r.examples) assert.ok(validateHypothesis(e.hypothesis).ok, e.id);
      assert.deepStrictEqual(by['quick-follow-up'].hypothesis.window, 'd30');
      assert.strictEqual(by['three-steps'].hypothesis.steps.length, 3);
      assert.strictEqual(by['with-cohort'].hypothesis.scope.require.length, 1);
      assert.ok(!JSON.stringify(r).match(/"p\d"/), 'no patient ids');
    });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});
