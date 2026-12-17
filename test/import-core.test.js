// Row B1a tests: the copied import helpers and interop adapter load and work here. Run: node --test test/import-core.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const core = require('../import-core.js');

test('file kinds, JSON and NDJSON parsing and the entry list', () => {
  assert.strictEqual(core.detectKind('a/b/x.ndjson').kind, 'ndjson');
  const { bundle, count } = core.parseJsonText('{"resourceType":"Patient","id":"1"}\n{"resourceType":"Condition","id":"2"}', 'x.ndjson');
  assert.strictEqual(count, 2);
  assert.strictEqual(core.toEntries(bundle).length, 2);
  assert.throws(() => core.parseJsonText('', 'x.json'), /empty/);
});

test('the interop adapter loads with its two source profiles', () => {
  const a = require('../interop/adapter.js');
  assert.strictEqual(typeof a.discover, 'function');
  assert.strictEqual(typeof a.readPatient, 'function');
  for (const f of ['hapi.json', 'vibe-emr.json']) assert.ok(require(`../interop/${f}`));
});
