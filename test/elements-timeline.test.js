// Owner ask (outside the rows): Elements tab timeline of ticked case ids. GET /api/elements/timeline, the pure layout and drawing, and the page wiring.
// The PostgreSQL test needs SMOKE_DATABASE_URL (throwaway database). Run: node --test test/elements-timeline.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createApp } = require('../server');
const { ddlFor } = require('../fhir-tables');
const { viewSql } = require('../cce');
const { audit } = require('../security.js');
const { TIMELINE_CASES_MAX, TIMELINE_PER_CASE, timelineSql } = require('../elements-routes');

const quiet = { log() {}, warn() {}, error() {} };
const auditStore = { async init() {}, async append() {} };
const url = process.env.SMOKE_DATABASE_URL;
const q = (o) => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v))}`).join('&');

async function withApp(db, fn, env = { AUTH_DISABLED: 'true' }) {
  const app = createApp({ env, auditStore, logger: quiet });
  app.locals.readonly = db;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const get = async (p) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`); return { status: r.status, json: await r.json() }; };
  try { await fn(get); } finally { srv.close(); }
}

// ---------------------------------------------------------------- the route, no database needed
test('timeline route: signed out 401, no database 503, bad input 400 before any SQL, unknown or bad batch refused', async () => {
  const seen = [];
  const db = { query: async (sql) => { seen.push(sql); return { rows: /pg_class/.test(sql) ? [{ batch: 'demo' }] : [] }; } };
  await withApp(db, async (get) => assert.strictEqual((await get(`/api/elements/timeline?${q({ batch: 'demo', cases: ['a'] })}`)).status, 401), {});
  await withApp(null, async (get) => assert.strictEqual((await get(`/api/elements/timeline?${q({ batch: 'demo', cases: ['a'] })}`)).status, 503));
  await withApp(db, async (get) => {
    const el = { resource: 'Observation', system: 's', code: 'c' };
    const bad = [
      q({ batch: 'demo' }), q({ batch: 'demo', cases: [] }), q({ batch: 'demo', cases: 'not json' }), q({ batch: 'demo', cases: ['a', ''] }), q({ batch: 'demo', cases: ['  '] }),
      q({ batch: 'demo', cases: [1] }), q({ batch: 'demo', cases: { a: 1 } }), q({ batch: 'demo', cases: ['x'.repeat(256)] }),
      q({ batch: 'demo', cases: Array.from({ length: TIMELINE_CASES_MAX + 1 }, (_, i) => `c${i}`) }),
      q({ batch: 'demo', cases: ['a'], elements: [] }), q({ batch: 'demo', cases: ['a'], elements: [{ resource: 'x' }] }), q({ batch: 'demo', cases: ['a'], elements: 'nope' }),
      q({ batch: 'demo', cases: ['a'], elements: Array.from({ length: 21 }, (_, i) => ({ ...el, code: `c${i}` })) })
    ];
    for (const b of bad) {
      const r = await get(`/api/elements/timeline?${b}`);
      assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_TIMELINE'], b.slice(0, 80));
    }
    assert.strictEqual(seen.length, 0, 'bad input never reaches the database');
    assert.strictEqual((await get(`/api/elements/timeline?${q({ batch: 'x;drop', cases: ['a'] })}`)).json.code, 'BAD_BATCH');
    assert.strictEqual((await get(`/api/elements/timeline?${q({ batch: 'other', cases: ['a'] })}`)).status, 404);
    assert.ok(!seen.join().includes('cce_other') && seen.every((s) => /pg_class/.test(s)));
    assert.throws(() => timelineSql('x;', false), /Invalid batch/);
  });
});

test('timeline route: case ids and elements travel as parameters, never in SQL text; duplicates of a case id are dropped', async () => {
  const calls = [];
  const db = { query: async (sql, params) => { if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] }; calls.push({ sql, params }); return { rows: [] }; } };
  await withApp(db, async (get) => {
    const evil = "x'; DROP TABLE fhir_patient_demo;--";
    let r = await get(`/api/elements/timeline?${q({ batch: 'demo', cases: ['a', 'b', 'a', evil] })}`);
    assert.deepStrictEqual([r.status, r.json.mode, r.json.elements, r.json.per_case_limit], [200, 'all', null, TIMELINE_PER_CASE]);
    assert.deepStrictEqual(calls[0].params, [['a', 'b', evil], TIMELINE_PER_CASE]);
    assert.ok(calls[0].sql.includes('FROM cce_demo') && !calls[0].sql.includes(evil) && !calls[0].sql.includes('unnest'));
    r = await get(`/api/elements/timeline?${q({ batch: 'demo', cases: ['a'], elements: [{ resource: 'Observation', system: 'http://loinc.org', code: '718-7' }, { resource: 'Condition', system: 'urn:t', code: 'x' }] })}`);
    assert.deepStrictEqual([r.status, r.json.mode, r.json.elements.length], [200, 'selected', 2]);
    assert.deepStrictEqual(calls[1].params, [['a'], TIMELINE_PER_CASE, ['Observation', 'Condition'], ['http://loinc.org', 'urn:t'], ['718-7', 'x']]);
    assert.ok(calls[1].sql.includes('unnest($3::text[], $4::text[], $5::text[])'));
  });
});

test('timeline route: events are shaped, counted per case, and carry no row numbers or source references; a database error leaks nothing', async () => {
  const row = (o) => ({ case_id: 'a', resource: 'Observation', system: 's', code: 'c', display: 'D', t: '2020-01-01', t_end: null, t_kind: 'effective', t_precision: 'day', value_num: '12.50', unit: 'g/dL', value_code: null, status: 'final', copies: 2, rn: 1, total: 2, ...o });
  let rows = [row(), row({ t: null, t_kind: 'effective', t_precision: null, value_num: null, copies: 1, rn: 2 })];
  let fail = false;
  const db = { query: async (sql) => { if (/pg_class/.test(sql)) return { rows: [{ batch: 'demo' }] }; if (fail) throw Object.assign(new Error('relation with SECRET'), { code: '42P01' }); return { rows }; } };
  await withApp(db, async (get) => {
    const r = (await get(`/api/elements/timeline?${q({ batch: 'demo', cases: ['a', 'b'] })}`)).json;
    assert.deepStrictEqual(r.cases, [{ case_id: 'a', total: 2, shown: 2, undated: 1 }, { case_id: 'b', total: 0, shown: 0, undated: 0 }]);
    assert.strictEqual(r.events[0].value, 12.5);
    assert.strictEqual(r.events[1].value, null);
    assert.strictEqual(r.events.length, 2);
    assert.ok(!/"rn"|"total"|source_ref/.test(JSON.stringify(r.events)));
    fail = true;
    const e = await get(`/api/elements/timeline?${q({ batch: 'demo', cases: ['a'] })}`);
    assert.deepStrictEqual([e.status, e.json.code], [500, 'ELEMENTS_FAILED']);
    assert.ok(!JSON.stringify(e.json).includes('SECRET'));
  });
});

test('timeline route is audited with its query string and needs only the base permission', () => {
  const c = audit.pure.classify('GET', '/api/elements/timeline');
  assert.deepStrictEqual([c.action, c.category, c.opts.query], ['elements.view', 'data', true]);
});

// ---------------------------------------------------------------- the route on real PostgreSQL
test('timeline on PostgreSQL: all or selected data points, duplicates once, undated last, per-case cap, nothing from other cases', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const batch = `tl_${process.pid}`;
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    for (const sql of ddlFor(batch)) await db.query(sql);
    const LOINC = 'http://loinc.org';
    const obs = (code, extra) => JSON.stringify({ code: { coding: [{ system: LOINC, code, display: `d${code}` }] }, status: 'final', ...extra });
    const put = (table, id, patient, json) => db.query(`INSERT INTO ${table}_${batch} (fhir_resource_id, patient_id, json_content) VALUES ($1, $2, $3)`, [id, patient, json]);
    const hb = { valueQuantity: { value: 12.5, unit: 'g/dL' }, effectiveDateTime: '2020-03-04T10:00:00Z' };
    await put('fhir_observation', 'o1', 'c1', obs('718-7', hb));
    await put('fhir_observation', 'o2', 'c1', obs('718-7', hb));                                           // an exact copy: counted once
    await put('fhir_observation', 'o3', 'c1', obs('718-7', { ...hb, status: 'entered-in-error' }));       // never merges with a valid one
    await put('fhir_observation', 'o4', 'c1', obs('718-7', { valueQuantity: { value: 9, unit: 'g/dL' }, effectiveDateTime: '2020-01' }));
    await put('fhir_observation', 'o5', 'c1', obs('2951-2', { valueQuantity: { value: 1, unit: 'mmol/L' } }));   // no time
    await put('fhir_observation', 'o6', 'c1', obs('2951-2', { valueQuantity: { value: 2, unit: 'mmol/L' } }));   // no time, different value
    await put('fhir_diagnosis', 'd1', 'c1', JSON.stringify({ code: { coding: [{ system: 'urn:t', code: 'x1', display: 'X one' }] }, onsetDateTime: '2020-01-02' }));
    await put('fhir_diagnosis', 'd2', 'c2', JSON.stringify({ code: { coding: [{ system: 'urn:t', code: 'x1', display: 'X one' }] }, onsetDateTime: '2021' }));
    await put('fhir_diagnosis', 'd3', 'unknown', JSON.stringify({ code: { coding: [{ system: 'urn:t', code: 'x1' }] }, onsetDateTime: '2021' }));
    await db.query(`INSERT INTO fhir_observation_${batch} (fhir_resource_id, patient_id, json_content)
      SELECT 'big' || g, 'big', jsonb_build_object('code', jsonb_build_object('coding', jsonb_build_array(jsonb_build_object('system', '${LOINC}', 'code', '718-7'))),
        'valueQuantity', jsonb_build_object('value', g, 'unit', 'g/dL'), 'effectiveDateTime', to_char(date '2019-01-01' + g, 'YYYY-MM-DD')) FROM generate_series(1, 410) g`);
    await db.query(viewSql(batch));
    await withApp(db, async (get) => {
      const base = { batch, cases: ['c1', 'c2', 'unknown', 'nobody'] };
      const r = (await get(`/api/elements/timeline?${q(base)}`)).json;
      assert.deepStrictEqual(r.cases.map((c) => [c.case_id, c.total, c.shown, c.undated]), [['c1', 6, 6, 2], ['c2', 1, 1, 0], ['unknown', 0, 0, 0], ['nobody', 0, 0, 0]]);
      const c1 = r.events.filter((e) => e.case_id === 'c1');
      assert.deepStrictEqual(c1.map((e) => [e.t, e.t_precision, e.code, e.value, e.status, e.copies]), [
        ['2020-01-01', 'month', '718-7', 9, 'final', 1],
        ['2020-01-02', 'day', 'x1', null, c1[1].status, 1],
        ['2020-03-04T10:00:00.000Z', 'instant', '718-7', 12.5, 'entered-in-error', 1],
        ['2020-03-04T10:00:00.000Z', 'instant', '718-7', 12.5, 'final', 2],
        [null, null, '2951-2', 1, 'final', 1],
        [null, null, '2951-2', 2, 'final', 1]]);
      assert.ok(c1.every((e) => e.t_kind));
      assert.deepStrictEqual(r.events.filter((e) => e.case_id === 'c2').map((e) => [e.t, e.t_precision, e.display]), [['2021-01-01', 'year', 'X one']]);
      assert.ok(!JSON.stringify(r).includes('source_ref') && !JSON.stringify(r).includes('"big"'), 'a case that was not asked for is never in the answer');

      const sel = (await get(`/api/elements/timeline?${q({ batch, cases: ['c1', 'c2'], elements: [{ resource: 'Observation', system: LOINC, code: '718-7' }] })}`)).json;
      assert.strictEqual(sel.mode, 'selected');
      assert.ok(sel.events.every((e) => e.code === '718-7' && e.resource === 'Observation'));
      assert.deepStrictEqual(sel.cases.map((c) => [c.case_id, c.total, c.shown]), [['c1', 3, 3], ['c2', 0, 0]]);

      const big = (await get(`/api/elements/timeline?${q({ batch, cases: ['big'] })}`)).json;
      assert.deepStrictEqual([big.cases[0].total, big.cases[0].shown, big.events.length], [410, TIMELINE_PER_CASE, TIMELINE_PER_CASE]);
      assert.deepStrictEqual([big.events[0].t, big.events[TIMELINE_PER_CASE - 1].t], ['2019-01-02', '2020-02-05'], 'the earliest rows are kept, oldest first');

      const evil = await get(`/api/elements/timeline?${q({ batch, cases: ["x'; DROP TABLE fhir_patient_" + batch + ';--'] })}`);
      assert.deepStrictEqual([evil.status, evil.json.cases[0].total], [200, 0]);
    });
  } finally {
    await db.query(`DROP VIEW IF EXISTS cce_${batch}`);
    const t = await db.query('SELECT tablename FROM pg_tables WHERE tablename LIKE $1', [`%${batch}`]);
    for (const r of t.rows) await db.query(`DROP TABLE ${r.tablename} CASCADE`);
    await db.end();
  }
});

// ---------------------------------------------------------------- the page
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:elements -->'), html.indexOf('<!-- END:elements -->'));
const between = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b); assert.ok(i > 0 && j > i, a); return html.slice(i, j); };

function node() {
  return { children: [], hidden: false, value: '', listeners: {}, attrs: {}, _t: '',
    get textContent() { return this._t; }, set textContent(v) { this._t = v; if (v === '') { this.children = []; this.value = ''; } },
    appendChild(c) { this.children.push(c); if (this.value === '' && c.value) this.value = c.value; return c; },
    addEventListener(t, f) { this.listeners[t] = f; }, setAttribute(k, v) { this.attrs[k] = v; } };
}
const all = (n, out = []) => { out.push(n); n.children.forEach((c) => all(c, out)); return out; };
const fakeDoc = () => { const els = {}; return { els, getElementById: (id) => (els[id] = els[id] || node()), createElement: (t) => Object.assign(node(), { tag: t }), createElementNS: (ns, t) => Object.assign(node(), { tag: t, ns }) }; };
const loadModel = () => { const ctx = { window: {}, Date, Object, Array, Math, String }; vm.createContext(ctx); vm.runInContext(between('/* BEGIN:timeline-model */', '/* END:timeline-model */'), ctx); return ctx.window.ElementTimeline; };

// arrays made inside the vm context have another Array prototype, so compare them as plain JSON
const plain = (x) => JSON.parse(JSON.stringify(x));
const ev = (o) => ({ case_id: 'p1', resource: 'Observation', system: 'http://loinc.org', code: '718-7', display: 'Hb', t: '2020-01-01', t_end: null, t_kind: 'effective', t_precision: 'day', value: null, unit: null, value_code: null, status: 'final', copies: 1, ...o });

test('markup: tick column and bar in the case-id list, a hidden timeline section with both choices, labelled', () => {
  for (const id of ['el-tl-bar', 'el-tl-count', 'el-tl-tick', 'el-tl-untick', 'el-tl-open', 'el-tl', 'el-tl-data-all', 'el-tl-data-sel', 'el-tl-sel-n', 'el-tl-scope-one', 'el-tl-scope-all', 'el-tl-case', 'el-tl-status', 'el-tl-fig', 'el-tl-legend', 'el-tl-list', 'el-tl-more', 'el-tl-close']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.match(panel, /id="el-tl"[^>]*hidden/);
  assert.match(panel, /<th>Tick<\/th><th>#<\/th><th>Case id<\/th>/);
  assert.match(panel, /id="el-tl-data-sel" disabled/);
  assert.ok(panel.includes('<legend>Data points</legend>') && panel.includes('<legend>Cases</legend>'));
  for (const h of ['Time kind', 'Precision', 'Copies']) assert.ok(panel.includes(`<th>${h}</th>`), h);
  assert.match(panel, /not why/, 'the page says it shows when, not why (PD-9)');
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html));
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

test('layout, one case: lanes by resource in a fixed order, same-time points stack, undated are not placed, a period gets a bar', () => {
  const T = loadModel();
  const events = [ev({ resource: 'Condition', code: 'x' }), ev({}), ev({}), ev({ t: null, t_precision: null }),
    ev({ resource: 'Encounter', code: 'e', t: '2020-02-01T09:00:00.000Z', t_end: '2020-02-01T10:00:00.000Z', t_precision: 'instant' }), ev({ t: '2020-03-01' })];
  const m = T.layout(events, { scope: 'one', width: 900 });
  assert.deepStrictEqual(plain(m.lanes.map((l) => l.key)), ['Condition', 'Encounter', 'Observation']);
  assert.deepStrictEqual(plain(m.undated), [3]);
  assert.strictEqual(m.marks.length, 5);
  const at = (i) => m.marks.find((k) => k.i === i);
  assert.deepStrictEqual([at(1).row, at(2).row, at(5).row], [0, 1, 0], 'two Observations at one time do not sit on each other');
  assert.strictEqual(at(1).x, at(2).x);
  assert.ok(at(5).x > at(4).x && at(4).x > at(1).x, 'x follows time');
  assert.ok(at(4).x2 !== null && at(4).x2 >= at(4).x && at(1).x2 === null);
  assert.deepStrictEqual([m.from, m.to], [Date.parse('2020-01-01'), Date.parse('2020-03-01')]);
  assert.strictEqual(m.lanes[1].y, m.lanes[0].y + m.lanes[0].h);
  assert.ok(m.marks.every((k) => k.cy >= k.lane.y && k.cy <= k.lane.y + k.lane.h));
  assert.ok(m.height > m.lanes[2].y + m.lanes[2].h);
});

test('layout, all cases: one lane per ticked case in tick order (an empty one too); a single moment or only undated data never breaks it', () => {
  const T = loadModel();
  const m = T.layout([ev({ case_id: 'p1' }), ev({ case_id: 'p2', t: '2020-06-01' })], { scope: 'all', cases: ['p2', 'p1', 'p3'], width: 900 });
  assert.deepStrictEqual(plain(m.lanes.map((l) => l.key)), ['p2', 'p1', 'p3']);
  assert.deepStrictEqual(plain(m.lanes.map((l) => l.rows.length)), [1, 1, 0]);
  assert.ok(m.lanes[2].h > 0 && m.marks.length === 2);
  const one = T.layout([ev({})], { scope: 'one', width: 900 });
  assert.ok(one.marks.length === 1 && Number.isFinite(one.marks[0].x) && one.marks[0].x >= 150 && one.marks[0].x <= 880, 'one moment still has a width');
  const none = T.layout([ev({ t: null })], { scope: 'one', width: 900 });
  assert.deepStrictEqual(plain([none.marks, none.lanes, none.undated, none.from]), [[], [], [0], null]);
  const bad = T.layout([ev({ t: 'not a date' })], { scope: 'one' });
  assert.deepStrictEqual(plain([bad.marks.length, bad.undated]), [0, [0]], 'a time that cannot be read is treated as no time');
});

test('time text keeps the precision and kind (PD-12); rows and values read plainly', () => {
  const T = loadModel();
  assert.deepStrictEqual([T.when(ev({ t: '2021-01-01', t_precision: 'year' })), T.when(ev({ t: '2020-06-01', t_precision: 'month' })), T.when(ev({ t: '2020-01-02' })),
    T.when(ev({ t: '2020-03-04T10:00:00.000Z', t_precision: 'instant' })), T.when(ev({ t: null }))], ['2021', '2020-06', '2020-01-02', '2020-03-04 10:00 UTC', 'no time']);
  assert.strictEqual(T.value(ev({ value: 12.5, unit: 'g/dL' })), '12.5 g/dL');
  assert.strictEqual(T.value(ev({ value: 0 })), '0');
  assert.strictEqual(T.value(ev({ value_code: 'POS' })), 'code POS');
  assert.strictEqual(T.value(ev({})), '');
  assert.deepStrictEqual(plain(T.row(ev({ value: 12.5, unit: 'g/dL', copies: 2 }))), ['p1', '2020-01-01', 'effective', 'day', 'Observation', '718-7', 'Hb', '12.5 g/dL', 2]);
  assert.strictEqual(T.row(ev({}))[8], '');
  assert.strictEqual(T.what(ev({ display: null, code: null })), 'no code (Observation)');
});

test('drawing: one labelled svg, a title and a shape per mark, a different shape for each resource, redraw replaces, nothing drawn without marks', () => {
  const T = loadModel(), doc = fakeDoc(), host = node();
  const events = [ev({ resource: 'Condition', code: 'x', display: 'X' }), ev({ value: 12.5, unit: 'g/dL', t: '2020-02-01' }), ev({ resource: 'Encounter', code: 'e', t: '2020-03-01', t_end: '2020-03-02' }), ev({ resource: 'Procedure', t: '2020-04-01' }),
    ev({ resource: 'MedicationStatement', t: '2020-05-01' }), ev({ resource: 'Immunization', t: '2020-06-01' }), ev({ resource: 'AllergyIntolerance', t: '2020-07-01' })];
  const model = T.layout(events, { scope: 'one', width: 900 });
  const svg = T.draw(host, doc, events, model, 'My label');
  const nodes = all(host);
  const svgs = nodes.filter((n) => n.tag === 'svg');
  assert.deepStrictEqual([svgs.length, svgs[0].attrs.role, svgs[0].attrs['aria-label'], svgs[0].attrs.viewBox], [1, 'img', 'My label', `0 0 900 ${model.height}`]);
  assert.strictEqual(svg, svgs[0]);
  const groups = nodes.filter((n) => n.attrs.class === 'el-tl-mark');
  assert.strictEqual(groups.length, 7);
  const titles = groups.map((g) => g.children.find((c) => c.tag === 'title').textContent);
  assert.ok(titles.every((t) => t.startsWith('p1: ')), titles[0]);
  assert.ok(titles.some((t) => t.includes('12.5 g/dL') && t.includes('(effective)')));
  assert.strictEqual(new Set(['Condition', 'Observation', 'Encounter', 'Procedure', 'MedicationStatement', 'Immunization', 'AllergyIntolerance'].map(T.shapeOf)).size, 7, 'seven resource types, seven shapes');
  assert.strictEqual(T.shapeOf('MedicationRequest'), T.shapeOf('MedicationStatement'), 'the two medication types read as one');
  assert.strictEqual(T.shapeOf('SomethingElse'), 'circle');
  assert.ok(groups.some((g) => g.children.some((c) => c.tag === 'line')), 'the period has a bar');
  const axis = nodes.filter((n) => n.tag === 'text' && /^\d{4}-\d\d-\d\d$/.test(n.textContent));
  assert.deepStrictEqual([axis.length, axis[0].attrs['text-anchor'], axis[axis.length - 1].attrs['text-anchor']], [5, 'middle', 'end'], 'the last date label ends at its tick instead of running off the figure');
  assert.match(T.legend(events), /circle = Condition; diamond = Encounter/);
  T.draw(host, doc, events, model, 'again');
  assert.strictEqual(all(host).filter((n) => n.tag === 'svg').length, 1);
  assert.strictEqual(T.draw(host, doc, [], T.layout([], { scope: 'one' }), 'none'), null);
  assert.deepStrictEqual(host.children, []);
});

// -- page wiring: the Elements script with the shared cache and the timeline model, over a fake page
const DICT = { elements: [{ resource: 'Observation', system: 'http://loinc.org', code: '718-7', display: 'Hb', count: 3, patients: 2, time_kinds: ['effective'], precisions: ['day'] },
  { resource: 'Condition', system: 'urn:t', code: 'x', display: 'X', count: 1, patients: 1, time_kinds: ['onset'], precisions: ['day'] }], truncated: false };
const defer = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return Object.assign(p, { resolve, reject }); };
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };
const EVENTS = [ev({ resource: 'Condition', system: 'urn:t', code: 'x', display: 'X', t_kind: 'onset' }), ev({ value: 12.5, unit: 'g/dL', t: '2020-03-04T10:00:00.000Z', t_precision: 'instant', copies: 2 }),
  ev({ t: null, t_precision: null, code: '2951-2', display: 'Na' }), ev({ case_id: 'p2', resource: 'Condition', system: 'urn:t', code: 'x', display: 'X', t: '2021-01-01', t_precision: 'year', t_kind: 'onset' })];

function page({ cases = ['p1', 'p2'], timeline } = {}) {
  const doc = fakeDoc(), calls = [];
  const routes = (u) => {
    calls.push(u);
    if (u.includes('/batches')) return Promise.resolve({ batches: ['demo'] });
    if (u.includes('parts=dictionary')) return Promise.resolve(JSON.parse(JSON.stringify(DICT)));
    if (u.includes('/labs')) return Promise.resolve({ labs: [], demo_range_note: 'n' });
    if (u.includes('/missingness')) return Promise.resolve({ missingness: [] });
    if (u.includes('/api/elements/cases?')) return Promise.resolve({ cases, has_more: false });
    if (u.includes('/api/elements/timeline?')) return (timeline || ((url) => {
      const sel = url.includes('&elements=');
      const events = sel ? EVENTS.filter((e) => e.resource === 'Observation' && e.t) : EVENTS;
      const ids = JSON.parse(decodeURIComponent(url.match(/cases=([^&]+)/)[1]));
      return Promise.resolve({ success: true, batch: 'demo', mode: sel ? 'selected' : 'all', elements: sel ? JSON.parse(decodeURIComponent(url.match(/elements=([^&]+)/)[1])) : null, per_case_limit: 400,
        cases: ids.map((c) => ({ case_id: c, total: events.filter((e) => e.case_id === c).length, shown: events.filter((e) => e.case_id === c).length, undated: events.filter((e) => e.case_id === c && !e.t).length })),
        events: events.filter((e) => ids.includes(e.case_id)) });
    }))(u);
    return Promise.reject({ status: 404 });
  };
  const fetch = (u) => routes(u).then((json) => ({ ok: true, json: () => Promise.resolve(json) }), (e) => ({ ok: false, status: e.status, json: () => Promise.resolve({ code: e.code }) }));
  const ctx = { document: doc, fetch, Promise, Date, window: {}, JSON, Object, Array, Math, String, encodeURIComponent };
  vm.createContext(ctx);
  vm.runInContext(between('/* BEGIN:element-data */', '/* END:element-data */'), ctx);
  ctx.ElementData = ctx.window.ElementData;
  vm.runInContext(between('/* BEGIN:timeline-model */', '/* END:timeline-model */'), ctx);
  const src = html.slice(html.indexOf("(function () {\n  var pick = document.getElementById('el-batch')"));
  vm.runInContext(src.slice(0, src.indexOf('})();') + 5), ctx);
  const els = doc.els;
  els['el-tl-data-all'].checked = true; els['el-tl-scope-one'].checked = true; els['el-tl-data-sel'].disabled = true;   // as the markup starts
  const ui = {
    els, calls, tl: () => calls.filter((u) => u.includes('/api/elements/timeline?')),
    async open() { els['tab-elements'].listeners.click(); await settle(); },
    async listCases(i = 0) { els['el-dict'].children[i].listeners.click(); await settle(); },
    box: (i) => els['el-cases-list'].children[i].children[0].children[0],
    tick(i, on = true) { const b = ui.box(i); b.checked = on; b.listeners.change(); return b; },
    dictBox: (i) => els['el-dict'].children[i].children[0].children[0],
    tickElement(i, on = true) { const b = ui.dictBox(i); b.checked = on; b.listeners.change(); },
    scope(one) { els['el-tl-scope-one'].checked = one; els['el-tl-scope-all'].checked = !one; els['el-tl-scope-one'].listeners.change(); },
    data(sel) { els['el-tl-data-sel'].checked = sel; els['el-tl-data-all'].checked = !sel; (sel ? els['el-tl-data-sel'] : els['el-tl-data-all']).listeners.change(); },
    svgLabel: () => { const s = all(els['el-tl-fig']).find((n) => n.tag === 'svg'); return s ? s.attrs['aria-label'] : null; },
    rows: () => els['el-tl-list'].children.map((tr) => tr.children.map((td) => String(td.textContent)))
  };
  return ui;
}

test('page: tick case ids, press Show timeline: the ticked ids go in tick order, all data points are asked for, the figure and the list are drawn', async () => {
  const ui = page();
  await ui.open(); await ui.listCases();
  assert.strictEqual(ui.els['el-tl-open'].disabled, true);
  assert.strictEqual(ui.els['el-tl-count'].textContent, '0 case ids ticked.');
  ui.tick(1); ui.tick(0);
  assert.strictEqual(ui.els['el-tl-count'].textContent, '2 case ids ticked.');
  assert.deepStrictEqual([ui.els['el-tl-open'].disabled, ui.els['el-tl-untick'].disabled], [false, false]);
  assert.strictEqual(ui.els['el-tl'].hidden, true);
  ui.els['el-tl-open'].listeners.click(); await settle();
  const u = ui.tl();
  assert.strictEqual(u.length, 1);
  assert.strictEqual(u[0], '/api/elements/timeline?batch=demo&cases=' + encodeURIComponent('["p2","p1"]'));
  assert.ok(!u[0].includes('elements='));
  assert.strictEqual(ui.els['el-tl'].hidden, false);
  assert.deepStrictEqual(ui.els['el-tl-case'].children.map((o) => o.value), ['p2', 'p1']);
  // one case id (the first ticked) is the starting view
  assert.match(ui.svgLabel(), /^Timeline of 1 data points for case id p2/);
  assert.deepStrictEqual(ui.rows().map((r) => r[0]), ['p2']);
  assert.match(ui.els['el-tl-status'].textContent, /^1 data point \(all data points\) for case id p2\./);
  assert.match(ui.els['el-tl-legend'].textContent, /^Shapes: circle = Condition/);
});

test('page: one case and all cases are two views of one answer (no second request); the undated and the copies are shown', async () => {
  const ui = page();
  await ui.open(); await ui.listCases();
  ui.tick(0); ui.tick(1);
  ui.els['el-tl-open'].listeners.click(); await settle();
  assert.deepStrictEqual(ui.rows().map((r) => r[0]), ['p1', 'p1', 'p1']);
  assert.match(ui.els['el-tl-status'].textContent, /1 without a time is listed, not drawn\./);
  assert.deepStrictEqual(ui.rows().map((r) => [r[1], r[2], r[3], r[7], r[8]]), [['2020-01-01', 'onset', 'day', '', ''], ['2020-03-04 10:00 UTC', 'effective', 'instant', '12.5 g/dL', '2'], ['no time', 'effective', '', '', '']]);
  ui.scope(false);
  assert.match(ui.svgLabel(), /^Timeline of 4 data points for 2 case ids/);
  assert.deepStrictEqual(ui.rows().map((r) => r[0]), ['p1', 'p1', 'p1', 'p2']);
  ui.els['el-tl-case'].value = 'p2'; ui.scope(true);
  assert.deepStrictEqual(ui.rows().map((r) => r[0]), ['p2']);
  assert.strictEqual(ui.tl().length, 1, 'switching cases never asks the server again');
});

test('page: only the selected elements: the choice is off until dictionary rows are ticked, then the request names just those elements', async () => {
  const ui = page();
  await ui.open();
  assert.strictEqual(ui.els['el-tl-data-sel'].disabled, true);
  ui.tickElement(0);
  assert.deepStrictEqual([ui.els['el-tl-data-sel'].disabled, ui.els['el-tl-sel-n'].textContent], [false, 1]);
  await ui.listCases(1);                       // clicking a row lists its case ids (ticks in the dictionary stay)
  ui.tick(0); ui.tick(1);
  ui.els['el-tl-open'].listeners.click(); await settle();
  assert.ok(!ui.tl()[0].includes('elements='), 'all data points is the starting choice');
  ui.data(true); await settle();
  const u = ui.tl()[1];
  assert.deepStrictEqual(JSON.parse(decodeURIComponent(u.match(/elements=([^&]+)/)[1])), [{ resource: 'Observation', system: 'http://loinc.org', code: '718-7' }]);
  assert.match(ui.els['el-tl-status'].textContent, /\(only the 1 selected elements\)/);
  assert.ok(ui.rows().every((r) => r[4] === 'Observation'));
  ui.data(false); await settle();
  assert.strictEqual(ui.tl().length, 3);
  assert.ok(!ui.tl()[2].includes('elements='));
  ui.data(true); await settle();
  ui.tickElement(0, false);                    // nothing ticked any more: the choice falls back to all data points
  assert.deepStrictEqual([ui.els['el-tl-data-sel'].disabled, ui.els['el-tl-data-sel'].checked, ui.els['el-tl-data-all'].checked], [true, false, true]);
});

test('page: a case with nothing for the selected elements says so; a case with more than the cap says how many are shown', async () => {
  const ui = page({ timeline: () => Promise.resolve({ success: true, batch: 'demo', mode: 'selected', elements: [{}, {}], per_case_limit: 400, cases: [{ case_id: 'p1', total: 0, shown: 0, undated: 0 }], events: [] }) });
  await ui.open(); ui.tickElement(0); await ui.listCases(1); ui.tick(0);
  ui.data(true); ui.els['el-tl-open'].listeners.click(); await settle();
  assert.match(ui.els['el-tl-status'].textContent, /^None of the selected elements is recorded for case id p1\./);
  assert.deepStrictEqual([all(ui.els['el-tl-fig']).some((n) => n.tag === 'svg'), ui.rows()], [false, []]);
  const big = page({ timeline: () => Promise.resolve({ success: true, batch: 'demo', mode: 'all', elements: null, per_case_limit: 400, cases: [{ case_id: 'p1', total: 912, shown: 1, undated: 0 }], events: [EVENTS[0]] }) });
  await big.open(); await big.listCases(); big.tick(0); big.els['el-tl-open'].listeners.click(); await settle();
  assert.match(big.els['el-tl-status'].textContent, /Case id p1 has 912 data points; the earliest 1 are shown\./);
});

test('page: at most 20 case ids; Tick all shown stops at 20 and says so; Clear ticks empties them', async () => {
  const ids = Array.from({ length: 25 }, (_, i) => `c${String(i).padStart(2, '0')}`);
  const ui = page({ cases: ids });
  await ui.open(); await ui.listCases();
  ui.els['el-tl-tick'].listeners.click();
  assert.match(ui.els['el-tl-count'].textContent, /^20 case ids ticked\. The timeline takes 1 to 20 case ids, so only the first 20 are ticked\.$/);
  assert.deepStrictEqual([ui.box(19).checked, ui.box(20).checked], [true, false]);
  const b = ui.tick(22);
  assert.strictEqual(b.checked, false);
  assert.match(ui.els['el-tl-count'].textContent, /^20 case ids ticked\. The timeline takes 1 to 20 case ids\.$/);
  ui.tick(3, false);
  assert.strictEqual(ui.els['el-tl-count'].textContent, '19 case ids ticked.');
  ui.els['el-tl-untick'].listeners.click();
  assert.deepStrictEqual([ui.els['el-tl-count'].textContent, ui.box(0).checked, ui.els['el-tl-open'].disabled], ['0 case ids ticked.', false, true]);
});

test('page: a new case list, Close and a batch reload drop the ticks and the timeline', async () => {
  const ui = page();
  await ui.open(); await ui.listCases(); ui.tick(0);
  ui.els['el-tl-open'].listeners.click(); await settle();
  assert.strictEqual(ui.els['el-tl'].hidden, false);
  await ui.listCases(1);
  assert.deepStrictEqual([ui.els['el-tl'].hidden, ui.els['el-tl-count'].textContent, ui.box(0).checked, ui.rows()], [true, '0 case ids ticked.', false, []]);
  ui.tick(0); ui.els['el-tl-open'].listeners.click(); await settle();
  ui.els['el-tl-close'].listeners.click();
  assert.deepStrictEqual([ui.els['el-tl'].hidden, ui.els['el-tl-count'].textContent], [true, '1 case id ticked.'], 'closing the timeline keeps the ticks');
  ui.els['el-cases-close'].listeners.click();
  assert.deepStrictEqual([ui.els['el-cases'].hidden, ui.els['el-tl-count'].textContent], [true, '0 case ids ticked.']);
  ui.els['el-batch'].listeners.change();
  assert.strictEqual(ui.els['el-tl'].hidden, true);
});

test('page: a failed read says so with the HTTP status and draws nothing; a slow older answer never replaces a newer one', async () => {
  const ui = page({ timeline: () => Promise.reject({ status: 500, code: 'ELEMENTS_FAILED' }) });
  await ui.open(); await ui.listCases(); ui.tick(0);
  ui.els['el-tl-open'].listeners.click(); await settle();
  assert.strictEqual(ui.els['el-tl-status'].textContent, 'The timeline could not be read (HTTP 500, ELEMENTS_FAILED).');
  assert.deepStrictEqual([all(ui.els['el-tl-fig']).some((n) => n.tag === 'svg'), ui.rows()], [false, []]);
  const slow = defer(), fast = ev({ resource: 'Procedure', t: '2020-05-05' });
  let n = 0;
  const ui2 = page({ timeline: () => (++n === 1 ? slow : Promise.resolve({ success: true, batch: 'demo', mode: 'all', elements: null, per_case_limit: 400, cases: [{ case_id: 'p1', total: 1, shown: 1, undated: 0 }], events: [fast] })) });
  await ui2.open(); await ui2.listCases(); ui2.tick(0);
  ui2.els['el-tl-open'].listeners.click();           // first request stays pending
  ui2.els['el-tl-open'].listeners.click(); await settle();   // second answers first
  assert.deepStrictEqual(ui2.rows().map((r) => r[4]), ['Procedure']);
  slow.resolve({ success: true, batch: 'demo', mode: 'all', elements: null, per_case_limit: 400, cases: [{ case_id: 'p1', total: 1, shown: 1, undated: 0 }], events: [EVENTS[0]] }); await settle();
  assert.deepStrictEqual(ui2.rows().map((r) => r[4]), ['Procedure'], 'the older answer is dropped');
});

test('page: the text list shows 200 rows, then 200 more on request', async () => {
  const many = Array.from({ length: 450 }, (_, i) => ev({ t: '2020-01-01', code: `c${i}` }));
  const ui = page({ timeline: () => Promise.resolve({ success: true, batch: 'demo', mode: 'all', elements: null, per_case_limit: 400, cases: [{ case_id: 'p1', total: 450, shown: 450, undated: 0 }], events: many }) });
  await ui.open(); await ui.listCases(); ui.tick(0);
  ui.els['el-tl-open'].listeners.click(); await settle();
  assert.deepStrictEqual([ui.rows().length, ui.els['el-tl-more'].hidden], [200, false]);
  ui.els['el-tl-more'].listeners.click(); assert.deepStrictEqual([ui.rows().length, ui.els['el-tl-more'].hidden], [400, false]);
  ui.els['el-tl-more'].listeners.click(); assert.deepStrictEqual([ui.rows().length, ui.els['el-tl-more'].hidden], [450, true]);
});
