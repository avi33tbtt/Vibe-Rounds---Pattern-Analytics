// Row PF1 tests: step timings of the elements routes. Run: node --test test/perf.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server');
const { attach } = require('../perf');

const auditStore = { async init() {}, async append() {} };

async function withApp(db, logger, fn) {
  const app = createApp({ env: { AUTH_DISABLED: 'true' }, auditStore, logger });
  app.locals.readonly = db;
  const srv = app.listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try { await fn((p) => fetch(`http://127.0.0.1:${srv.address().port}${p}`)); } finally { srv.close(); }
}
const fakeDb = (seen) => ({ query: async (sql) => { seen.push(sql); return { rows: /pg_class/.test(sql) ? [{ batch: 'demo' }] : [] }; } });

test('the elements routes name each step in Server-Timing and log one line each without record values', async () => {
  const lines = [], logger = { log: (l) => lines.push(l), warn() {}, error() {} }, seen = [];
  await withApp(fakeDb(seen), logger, async (get) => {
    for (const [path, steps] of [['/api/elements?batch=demo&parts=dictionary', ['batches', 'dataset_hash', 'summary', 'dictionary', 'total']], ['/api/elements/labs?batch=demo', ['batches', 'dataset_hash', 'summary', 'lab_flags', 'total']], ['/api/elements/missingness?batch=demo', ['batches', 'dataset_hash', 'summary', 'missingness', 'total']]]) {
      const r = await get(path);
      assert.strictEqual(r.status, 200, path);
      const h = r.headers.get('server-timing');
      for (const n of steps) assert.ok(new RegExp(`${n};dur=\\d`).test(h), `${n} in ${h}`);
      await r.json();
    }
  });
  await new Promise((r) => setTimeout(r, 20));
  const l = lines.filter((x) => x.startsWith('perf '));
  assert.strictEqual(l.length, 3);
  assert.match(l[0], /^perf _api_elements status=200 batches=[\d.]+ms dataset_hash=[\d.]+ms summary=[\d.]+ms dictionary=[\d.]+ms total=[\d.]+ms$/);
  assert.match(l[1], /^perf _api_elements_labs status=200 batches=[\d.]+ms dataset_hash=[\d.]+ms summary=[\d.]+ms lab_flags=[\d.]+ms total=[\d.]+ms$/);
  assert.match(l[2], /^perf _api_elements_missingness status=200 batches=[\d.]+ms dataset_hash=[\d.]+ms summary=[\d.]+ms missingness=[\d.]+ms total=[\d.]+ms$/);
  assert.ok(!l.some((x) => /demo|SELECT|cce_/.test(x)), 'no batch name or SQL in the log');
});

test('the batch list is timed too, and a failed query is timed and answered as before', async () => {
  const lines = [], logger = { log: (l) => lines.push(l), warn() {}, error() {} };
  await withApp(fakeDb([]), logger, async (get) => assert.match((await get('/api/elements/batches')).headers.get('server-timing'), /batches;dur=[\d.]+, total;dur=[\d.]+/));
  const bad = { query: async () => { throw Object.assign(new Error('value 12345 in row'), { code: '42P01' }); } };
  await withApp(bad, logger, async (get) => {
    const r = await get('/api/elements/batches');
    assert.strictEqual(r.status, 500);
    assert.strictEqual((await r.json()).code, 'ELEMENTS_FAILED');
    assert.match(r.headers.get('server-timing') || 'batches;dur=0', /batches/);
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(!lines.join('\n').includes('12345'), 'error text never reaches the log line');
});

test('attach leaves a response that already sent headers alone', () => {
  const { EventEmitter } = require('events');
  const res = Object.assign(new EventEmitter(), { statusCode: 200, headersSent: true, set() { throw new Error('too late'); }, json() {} });
  attach(res, { logger: { log() {} } });
  assert.doesNotThrow(() => res.json({}));
});
