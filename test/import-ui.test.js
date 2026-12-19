// Row B2a tests: Data tab import shell. Run: node --test test/import-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:data -->'), html.indexOf('<!-- END:data -->'));

test('Data panel has the data-use notice and an unticked attestation checkbox (PD-17)', () => {
  assert.match(panel, /de-identified and ethically approved|de-identified data that is ethically approved and legally permitted/);
  assert.match(panel, /<input type="checkbox" id="imp-attest">/);
  assert.ok(!/id="imp-attest"[^>]*checked/.test(panel));
});

test('batch name, file and folder pickers exist with labels', () => {
  for (const id of ['imp-batch', 'imp-files', 'imp-folder']) {
    assert.ok(panel.includes(`id="${id}"`), id);
    assert.ok(panel.includes(`for="${id}"`), `label for ${id}`);
  }
  assert.match(panel, /webkitdirectory/);
});

test('send button starts disabled and is gated on the attestation, batch, password and files', () => {
  assert.match(panel, /id="imp-send" disabled/);
  assert.match(html, /\$\('imp-send'\)\.disabled = !ready\(\)/);
  assert.match(html, /function ready\(\) \{ return attest\.checked && [^}]*pw\.value\.length > 0 && files\.length > 0/);
});

test('send posts only to the import route, always with attested:true and the password header', () => {
  assert.deepStrictEqual([...html.matchAll(/fetch\('([^']*)'/g)].map((m) => m[1]).filter((u) => u.startsWith('/api/import')), ['/api/import/fhir']);   // the status strip (B3c) has its own read-only fetch
  assert.match(html, /attested: true/);
  assert.match(html, /'x-import-password': pw\.value/);
  assert.ok(!/XMLHttpRequest|sendBeacon/.test(html));
  assert.match(html, /pw\.value = ''/);   // password cleared after each run
});

test('file names are shown with textContent only, no innerHTML, no browser storage', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(html));
  // browser storage is allowed only in the AI settings block (owner ask: Save keeps provider, endpoint, model and key); never for patient data
  const aiBlock = html.slice(html.indexOf('/* BEGIN:ai-saved-settings */'), html.indexOf('/* END:ai-saved-settings */'));
  assert.ok(aiBlock.length > 100 && html.split('/* BEGIN:ai-saved-settings */').length === 2);
  assert.ok(!/localStorage|sessionStorage|indexedDB/.test(html.replace(aiBlock, '')));
  assert.match(html, /li\.textContent = /);
});

test('server serves the browser helper', async () => {
  const { createApp } = require('../server');
  const http = require('http');
  const app = createApp({ env: { AUTH_DISABLED: '1' } });
  const srv = http.createServer(app).listen(0);
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/import-client.js`);
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get('content-type'), /javascript/);
    assert.match(await res.text(), /ImportClient/);
  } finally { srv.close(); }
});

test('retry sends only parts that failed, keeps them in memory only, and the report lines are focusable', () => {
  assert.match(panel, /id="imp-retry" disabled/);
  assert.match(html, /failed\.filter\(function \(c\) \{ return !c\.tooLarge; \}\)/);
  assert.match(html, /li\.tabIndex = 0/);
  assert.match(html, /files = \[\]; failed = \[\]/);   // Clear files also drops unsent parts
  assert.match(html, /@media \(max-width:480px\)/);
});
