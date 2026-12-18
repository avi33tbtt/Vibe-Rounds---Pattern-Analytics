// Row PJ11: heavy work stays inside a job. Run: node --test test/heavy-work.test.js
// Rule 10 (TRACKER.md): a route never scans a whole batch inside one request.
// A route file may not call loadBatch(, testBatch( or buildReport( (each reads every event of a batch),
// except the legacy calls listed below. Every entry names the row that removes it; an entry that no
// longer matches fails the test, so the list can only shrink. Use loadBucket / testBatchChunked in a job instead.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const HEAVY = ['loadBatch', 'testBatch', 'buildReport'];
// file -> { call: removing row }
const LEGACY = {};   // PJ12d removed the last entry; a new entry needs the owner's OK

const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
const routeFiles = () => fs.readdirSync(ROOT).filter((n) => /-routes\.js$/.test(n) || n === 'server.js');
const callsIn = (file) => {
  const src = code(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  return HEAVY.filter((name) => new RegExp(`(^|[^\\w.])(await\\s+)?${name}\\s*\\(`).test(src));
};

test('no route file runs a whole-batch scan outside the legacy allowlist', () => {
  const bad = [];
  for (const f of routeFiles()) {
    for (const name of callsIn(f)) if (!(LEGACY[f] && LEGACY[f][name])) bad.push(`${f} calls ${name}(): run it as a job (jobs.js, chunked.js)`);
  }
  assert.deepStrictEqual(bad, []);
});

test('every allowlist entry still matches a call and names a row', () => {
  for (const [f, entries] of Object.entries(LEGACY)) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} is gone: remove its allowlist entry`);
    const found = callsIn(f);
    for (const [name, row] of Object.entries(entries)) {
      assert.ok(/^[A-Z]+\d+[a-z]?$/.test(row), `${f} ${name}: entry must name a tracker row`);
      assert.ok(found.includes(name), `${f} no longer calls ${name}(): remove the allowlist entry (${row} is done)`);
    }
  }
});

test('the detector sees the forms it must catch', () => {
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hw-'));
  const probe = (s) => { const f = path.join(tmp, 'x.js'); fs.writeFileSync(f, s); const src = code(fs.readFileSync(f, 'utf8')); return HEAVY.filter((n) => new RegExp(`(^|[^\\w.])(await\\s+)?${n}\\s*\\(`).test(src)); };
  assert.deepStrictEqual(probe('const r = await loadBatch(db, b);'), ['loadBatch']);
  assert.deepStrictEqual(probe('x = testBatch(db, b, h);'), ['testBatch']);
  assert.deepStrictEqual(probe('return buildReport (db, b, h);'), ['buildReport']);
  assert.deepStrictEqual(probe('// loadBatch(db, b)\n/* testBatch( */ testBatchChunked(db);'), []);
  assert.deepStrictEqual(probe('const { loadBatch } = require("./cascade-test");'), []);
  fs.rmSync(tmp, { recursive: true });
});
