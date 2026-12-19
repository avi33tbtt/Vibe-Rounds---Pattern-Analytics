// Row C14d tests: POST /api/discover/records answers a capped list of record references, refuses a small cell, never shows a patient id, audits counts only.
// Fake pools only. Run: node --test test/discover-records.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const D = require('../discover-routes');
const { requiredPermission } = require('../security').auth.pure;
const quiet = { log() {}, warn() {}, error() {} };
const el = (code) => ({ system: 'S', code });
const OK = { batch: 'demo', kind: 'association', pair: { a: el('a'), b: el('b') }, params: { association: { min_exposed: 20 } } };
const REFS = [{ ok: true, resource: 'Condition', source_ref: 'c1', patient: 'PT-SECRET-1' }, { ok: true, resource: 'Observation', source_ref: 'o2', patient: 'PT-SECRET-2' }];

function readDb(rows = REFS) {
  const seen = [];
  return { seen, async query(text, values) { seen.push({ text, values }); return { rows: /pg_class/.test(text) ? [{ batch: 'demo' }] : rows }; } };
}
async function withApp({ db = readDb() } = {}, fn) {
  const app = express(), audits = [];
  app.use((req, res, next) => { res.on('finish', () => audits.push(req.auditDetails)); next(); });
  D.register(app, { getReadonly: () => db, getPool: () => null, logger: quiet });
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const call = async (body, raw) => { const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/discover/records`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw !== undefined ? raw : JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  try { await fn({ call, db, audits }); } finally { srv.close(); }
}

test('answers the capped list: resource and source_ref only, one statement on the read-only pool, default cap 20', async () => {
  await withApp({}, async ({ call, db, audits }) => {
    const r = await call(OK);
    assert.deepStrictEqual([r.status, r.json.success, r.json.cap, r.json.refs], [200, true, 20, [{ resource: 'Condition', source_ref: 'c1' }, { resource: 'Observation', source_ref: 'o2' }]]);
    assert.ok(!JSON.stringify(r.json).includes('SECRET'));
    const q = db.seen.filter((x) => !/pg_class/.test(x.text));
    assert.deepStrictEqual([q.length, q[0].values.slice(-2)], [1, [5, 20]]);
    assert.ok(db.seen.every((x) => /^\s*(SELECT|WITH)/i.test(x.text)));
    assert.deepStrictEqual(audits, [{ batch: 'demo', kind: 'association', refs: 2 }]);
  });
});

test('a small cell is 400 SMALL_CELL with no reference; the audit keeps counts only', async () => {
  await withApp({ db: readDb([{ ok: false, resource: null, source_ref: null }]) }, async ({ call, audits }) => {
    for (const kind of ['association', 'sequence', 'unexpected', 'rare']) {
      const r = await call({ ...OK, kind, params: { [kind]: { min_exposed: 20 } } });
      assert.deepStrictEqual([r.status, r.json.code, r.json.refs], [400, 'SMALL_CELL', undefined]);
    }
    assert.deepStrictEqual(audits[0], { batch: 'demo', kind: 'association', refs: 0, refused: 'small_cell' });
    assert.ok(!JSON.stringify(audits).includes('"a"') && !JSON.stringify(audits).includes('S|'));
  });
});

test('cap enforced: 1 to 50 whole numbers, a larger or odd value is refused, a smaller one is used', async () => {
  await withApp({}, async ({ call, db }) => {
    for (const limit of [0, 51, 2.5, '3', null]) assert.strictEqual((await call({ ...OK, limit })).json.code, 'BAD_RECORDS', String(limit));
    assert.deepStrictEqual([(await call({ ...OK, limit: 50 })).json.cap, (await call({ ...OK, limit: 1 })).json.refs.length], [50, 1]);
  });
});

test('temporal, rate and outlier have no drill-down; bad input is 400; unknown batch is 404', async () => {
  await withApp({}, async ({ call }) => {
    for (const kind of ['temporal', 'rate', 'outlier']) assert.deepStrictEqual([(await call({ ...OK, kind })).status, (await call({ ...OK, kind })).json.code], [400, 'NO_DRILLDOWN']);
    const bad = async (body) => { const r = await call(body); assert.deepStrictEqual([r.status, r.json.code], [400, 'BAD_RECORDS'], JSON.stringify(body)); };
    await bad({ ...OK, kind: 'nope' });
    await bad({ ...OK, kind: undefined });
    await bad({ ...OK, pair: { a: el('a') } });
    await bad({ ...OK, pair: { a: el('a'), b: el('a') } });
    await bad({ ...OK, pair: { a: el('a'), b: { ...el('b'), value_rule: {} } } });
    await bad({ ...OK, pair: { a: el('a'), b: el('b'), c: el('c') } });
    await bad({ ...OK, params: { association: { min_expsoed: 20 } } });
    assert.strictEqual((await call({ ...OK, batch: 'x;drop' })).json.code, 'BAD_BATCH');
    assert.strictEqual((await call({ ...OK, batch: 'other' })).json.code, 'NO_BATCH');
    assert.strictEqual((await call(undefined, '{oops')).json.code, 'BAD_JSON');
  });
  await withApp({ db: null }, async ({ call }) => assert.strictEqual((await call(OK)).json.code, 'NO_DATABASE'));
});

test('wiring: patterns:run covers the route', () => {
  assert.strictEqual(requiredPermission('POST', '/api/discover/records'), 'patterns:run');
});
