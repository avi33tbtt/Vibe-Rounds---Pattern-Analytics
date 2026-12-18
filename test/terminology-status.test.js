// Row B3c tests: terminology status strip and its endpoint. Run: node --test test/terminology-status.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../server.js');
const T = require('../terminology');
const { auth } = require('../security');

const quiet = { log() {}, warn() {}, error() {} };
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

async function get(p, env = { AUTH_DISABLED: 'true' }) {
  const auditStore = { async init() {}, async append() {} };
  const srv = createApp({ env, auditStore, logger: quiet }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  try { const r = await fetch(`http://127.0.0.1:${srv.address().port}${p}`); return { status: r.status, json: await r.json().catch(() => null) }; } finally { srv.close(); }
}

test('status counts match the dictionaries, hand-counted per system', async () => {
  const k = (o) => Object.keys(o).length;
  const r = await get('/api/terminology/status');
  assert.strictEqual(r.status, 200);
  const by = Object.fromEntries(r.json.systems.map((s) => [s.key, s.codes]));
  assert.deepStrictEqual(by, { snomed: 18 + 6 + 5 + 4, rxnorm: 14, loinc: 14, cvx: 3 });
  assert.strictEqual(r.json.total, 18 + 6 + 5 + 4 + 14 + 14 + 3);
  assert.strictEqual(k(T.CONDITIONS), 18);
});

test('it says plainly that this is a demo dictionary', async () => {
  const r = await get('/api/terminology/status');
  assert.strictEqual(r.json.kind, 'demo');
  assert.match(r.json.label, /^Demo dictionary/);
  assert.match(r.json.label, /not a terminology server/);
});

test('the route needs only sign-in and exposes no patient data', async () => {
  assert.strictEqual(auth.pure.requiredPermission('GET', '/api/terminology/status'), 'app:access');
  const r = await get('/api/terminology/status');
  assert.deepStrictEqual(Object.keys(r.json).sort(), ['kind', 'label', 'success', 'systems', 'total']);
});

test('the strip is filled with textContent, and the page still reaches only known routes', () => {
  assert.match(html, /el\.textContent = j\.label/);
  assert.deepStrictEqual([...html.matchAll(/fetch\('([^']*)'/g)].map((m) => m[1]).sort(), ['/api/cascade/examples/start', '/api/cascade/save/start', '/api/cascade/test/start', '/api/elements/batches', '/api/import/fhir', '/api/populations', '/api/populations/', '/api/populations/', '/api/populations/', '/api/terminology/status']);   // element parts go through ElementData (PF5a)
  assert.ok(!/innerHTML/.test(html));
});
