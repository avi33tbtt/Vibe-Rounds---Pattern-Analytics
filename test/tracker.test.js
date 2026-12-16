'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const t = require('../tools/tracker');

const root = path.join(__dirname, '..');

test('tracker and plan files are consistent and small', () => assert.deepStrictEqual(t.check(root), []));

test('done archives the row, unblocks the next one and moves an empty phase', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'trk-'));
  fs.mkdirSync(path.join(d, 'tracker'));
  fs.writeFileSync(path.join(d, 'TRACKER.md'), '| A | X | `tracker/PHASE-A.md` | OPEN | 2 | 0 |\n');
  fs.writeFileSync(path.join(d, 'tracker/PHASE-A.md'), '| A1 |  | S | one | TODO |  | r | n |\n| A2 | A1 | S | two | TODO |  | r | n |\n');
  assert.strictEqual(t.next(d).id, 'A1');
  t.archive(d, 'A1', 'did it', '2026-12-16');
  assert.strictEqual(t.next(d).id, 'A2');
  t.archive(d, 'A2', 'did it', '2026-12-16');
  assert.strictEqual(t.next(d), null);
  assert.ok(!fs.existsSync(path.join(d, 'tracker/PHASE-A.md')));
  assert.match(fs.readFileSync(path.join(d, 'docs/archive/tracker/PHASE-A.md'), 'utf8'), /\| A1 \|.*DONE.*did it/);
});
