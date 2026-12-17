// Row B8c tests: Elements tab. Run: node --test test/elements-ui.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const panel = html.slice(html.indexOf('<!-- BEGIN:elements -->'), html.indexOf('<!-- END:elements -->'));

test('the panel has a labelled batch picker, a dictionary table and a missingness table', () => {
  for (const id of ['el-batch', 'el-status', 'el-dict', 'el-miss']) assert.ok(panel.includes(`id="${id}"`), id);
  assert.ok(panel.includes('for="el-batch"'));
  for (const h of ['Time kinds', 'Precision', 'No time', 'No code']) assert.ok(panel.includes(`<th>${h}</th>`), h);
});

test('the script reads the two element routes and writes with textContent only', () => {
  assert.match(html, /fetch\('\/api\/elements\/batches'/);
  assert.match(html, /encodeURIComponent\(batch\)/);
  assert.match(html, /td\.textContent = /);
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(html));
});

test('every script block on the page parses', () => {
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
});

test('lab flags and range sources have columns, and demo ranges are labelled', () => {
  for (const h of ['Lab flags', 'Range source']) assert.ok(panel.includes(`<th>${h}</th>`), h);
  assert.match(panel, /id="el-note" hidden/);
  assert.match(html, /tally\(e\.flags\), tally\(e\.range_sources\)/);
  assert.match(html, /note\.textContent = [^\n]*j\.demo_range_note/);
});
