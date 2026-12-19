// Row A2 tests: health route, page shell, no data routes (run with the sign-in gate off; A3f). Run: node --test test/server.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../server.js');

let srv, base;
test.before(async () => {
  srv = createApp({ env: { AUTH_DISABLED: 'true' }, logger: { log() {}, warn() {}, error() {} } }).listen(0, '127.0.0.1');   // the gate is tested in auth-wiring.test.js
  await new Promise((r) => srv.once('listening', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
test.after(() => srv.close());

test('GET /health is ok, not cached, and hides the framework', async () => {
  const r = await fetch(base + '/health');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('cache-control'), 'no-store');
  assert.strictEqual(r.headers.get('x-powered-by'), null);
  assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
  const j = await r.json();
  assert.strictEqual(j.ok, true);
});

test('GET / serves the page with all eleven sections and matching markers', async () => {
  const r = await fetch(base + '/');
  assert.strictEqual(r.status, 200);
  assert.match(r.headers.get('content-type'), /html/);
  const html = await r.text();
  const keys = ['data', 'elements', 'cascade', 'discover', 'registry', 'review', 'revalidate', 'relationships', 'share', 'validation', 'about'];
  for (const k of keys) {
    assert.ok(html.includes(`<!-- BEGIN:${k} -->`), `BEGIN:${k}`);
    assert.ok(html.includes(`<!-- END:${k} -->`), `END:${k}`);
    assert.ok(html.includes(`data-tab="${k}"`), `tab ${k}`);
  }
  assert.ok(html.includes('Not for clinical use'));
});

test('no data routes exist yet', async () => {
  for (const p of ['/api/discover', '/api/relations']) {   // /api/runs exists since row C12d, /api/patterns since row D4
    assert.strictEqual((await fetch(base + p)).status, 404, p);
  }
});
