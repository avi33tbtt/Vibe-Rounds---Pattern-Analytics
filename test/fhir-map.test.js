// Row B1c tests: resource to column values, on synthetic bundles copied from the Case app. Run: node --test test/fhir-map.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const m = require('../fhir-map.js');

const dir = path.join(__dirname, 'fixtures', 'bundles');

test('every fixture resource maps to as many values as its table has columns', () => {
  const files = fs.readdirSync(dir);
  assert.strictEqual(files.length, 4);
  for (const f of files) {
    for (const { resource } of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).entry) {
      const row = m.mapResource(resource, resource.id, m.safeJson(resource), 'b1');
      assert.ok(row, `${f} ${resource.resourceType}`);
      assert.strictEqual(row[1].length, m.DEFS[row[0]].cols.length, row[0]);
    }
  }
});

test('odd values become null; unknown resource types are not stored', () => {
  assert.strictEqual(m.safeDate('2024'), '2024-01-01');
  assert.strictEqual(m.safeDate('2024-13-01'), null);
  assert.strictEqual(m.safeTs('2024-02-03T10:11:12Z'), '2024-02-03 10:11:12');
  assert.strictEqual(m.safeNum('abc'), null);
  assert.strictEqual(m.mapResource({ resourceType: 'Binary' }, 'x', '{}', 'b1'), null);
  const c = m.mapResource({ resourceType: 'Condition', subject: { reference: 'Patient/p1' } }, 'c1', '{}', 'b1');
  assert.strictEqual(c[1][2], 'p1');
});
