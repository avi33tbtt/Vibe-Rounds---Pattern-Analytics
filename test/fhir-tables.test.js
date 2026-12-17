// Row B1b tests: batch names and table DDL. Run: node --test test/fhir-tables.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const t = require('../fhir-tables.js');

test('batch names are reduced to safe lower-case suffixes', () => {
  assert.strictEqual(t.sanitizeBatchId('Demo Pack-1'), 'demo_pack_1');
  assert.strictEqual(t.sanitizeBatchId("a'; DROP TABLE x;--"), 'a___drop_table_x');
  assert.ok(!t.validSuffix('') && !t.validSuffix('x'.repeat(31)) && t.validSuffix('x'.repeat(30)) && !t.validSuffix('a-b'));
  assert.ok(t.isReservedSuffix('emr') && t.isReservedSuffix('emr_2') && !t.isReservedSuffix('emergency'));
});

test('DDL covers nine tables, repeats safely and refuses a raw name', () => {
  const ddl = t.ddlFor('b1');
  assert.strictEqual(ddl.length, 9);
  for (const s of ddl.join('\n').match(/CREATE (TABLE|INDEX)[^\n]*/g)) assert.match(s, /IF NOT EXISTS/);
  assert.ok(ddl.join('').includes('fhir_diagnosis_b1'));
  assert.throws(() => t.ddlFor('a; DROP'), /Invalid batch/);
});
