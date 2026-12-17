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

test('the copies are not wired into the server yet', () => {
  const server = require('fs').readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!/terminology/.test(server));
});
