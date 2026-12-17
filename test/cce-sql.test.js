// Row B5a tests: SQL text for the time columns. No database. Run: node --test test/cce-sql.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { timeColumns } = require('../cce-sql');
const { PRIMARY } = require('../cce-time');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'cce-sql.js'), '--selftest']).toString(), /selftest: ok/);
});

test('every type with a time rule gets SQL; unknown types and unsafe column names are refused', () => {
  for (const type of Object.keys(PRIMARY)) assert.ok(timeColumns(type).includes(' AS t_end'), type);
  assert.throws(() => timeColumns('Patient'));
  for (const bad of ['a b', "a'", 'a.b.c', 'A', '']) assert.throws(() => timeColumns('Condition', bad), bad);
});

test('t_end is null text for types with no Period path', () => {
  assert.ok(timeColumns('Immunization').includes('NULL::text AS t_end'));
});
