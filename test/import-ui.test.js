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

test('send button starts disabled and nothing is sent yet', () => {
  assert.match(panel, /id="imp-send" disabled/);
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(html));
  assert.match(html, /\$\('imp-send'\)\.disabled = true/);
});

test('file names are shown with textContent only, no innerHTML, no browser storage', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(html));
  assert.ok(!/localStorage|sessionStorage|indexedDB/.test(html));
  assert.match(html, /li\.textContent = /);
});
