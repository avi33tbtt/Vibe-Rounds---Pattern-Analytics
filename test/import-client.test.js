// Row B2b tests. Run: node --test test/import-client.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('child_process');
const path = require('path');
const ic = require('../import-client');
const { resourcesOf } = require('../import-routes');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'import-client.js'), '--selftest']).toString(), /selftest: ok/);
});

test('client and server agree on which resources a payload holds', () => {
  const p = { resourceType: 'Patient', id: '1' };
  for (const v of [{ resourceType: 'Bundle', entry: [{ resource: p }, { nope: 1 }] }, [p, { x: 1 }], p, { a: 1 }, 5]) {
    assert.deepStrictEqual(ic.resourcesOf(v), resourcesOf(v));
  }
});

test('chunks of the shipped fixtures stay under a small limit and lose nothing', () => {
  const fs = require('fs');
  const dir = path.join(__dirname, 'fixtures', 'bundles');
  const files = fs.readdirSync(dir).map((n) => ({ name: n, text: fs.readFileSync(path.join(dir, n), 'utf8') }));
  const r = ic.check(files);
  const ch = ic.chunk(r.resources, 'demo', 4000 / 0.9);
  assert.strictEqual(ch.reduce((n, c) => n + c.resources.length, 0), r.resources.length);
  ch.filter((c) => !c.tooLarge).forEach((c) => assert.ok(Buffer.byteLength(JSON.stringify({ batchId: 'demo', attested: true, bundle: c.resources })) <= 4000));
});

test('parse errors name the file and line but never record content', () => {
  const e = ic.parseText('f.ndjson', '{"resourceType":"Patient","name":"Secret Name"}\n{bad Secret Name').error;
  assert.strictEqual(e, 'f.ndjson: line 2 is not valid JSON.');
});
