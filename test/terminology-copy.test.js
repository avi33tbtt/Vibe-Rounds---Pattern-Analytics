// Row B3a tests: the copied terminology modules run their own self-tests unedited. Run: node --test test/terminology-copy.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const path = require('path');

for (const [file, expect] of [['terminology.js', /all checks passed/], ['terminology-files.js', /selftest: ok/]]) {
  test(`${file} --selftest passes`, () => {
    assert.match(execFileSync('node', [path.join(__dirname, '..', file), '--selftest']).toString(), expect);
  });
}

test('only terminology.js is wired into the server (read-only counts, B3c); the file loader is not', () => {
  const server = require('fs').readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!/terminology-files/.test(server));
});

// Row B3b
for (const [file, expect] of [['knowledge.js', /all self-tests passed/], ['population.js', /all checks passed/]]) {
  test(`${file} --selftest passes`, () => {
    assert.match(execFileSync('node', [path.join(__dirname, '..', file), '--selftest'], { timeout: 120000 }).toString(), expect);
  });
}

test('knowledge.js and population.js are not wired into the server or any route file', () => {
  const fs = require('fs');
  for (const f of ['server.js', 'import-routes.js']) {
    assert.ok(!/knowledge|population/.test(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')), f);
  }
});
