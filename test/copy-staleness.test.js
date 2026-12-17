// Row A4: copied modules match the hashes in docs/COPIED.md. Run: node --test test/copy-staleness.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
// line endings are normalised, so a Windows checkout does not look like an edit
const sha = (f) => crypto.createHash('sha256').update(read(f).replace(/\r\n/g, '\n')).digest('hex');
const rows = read('docs/COPIED.md').split('\n').filter((l) => l.startsWith('| `')).map((l) => {
  const [file, , commit, base, current, edited, edits] = l.split('|').slice(1, -1).map((c) => c.trim().replace(/^`|`$/g, ''));
  return { file, commit, base, current, edited, edits };
});

test('the table lists the copied modules with a pinned commit and two hashes', () => {
  for (const f of ['security.js', 'login.html']) assert.ok(rows.some((r) => r.file === f), f);
  for (const r of rows) {
    assert.match(r.commit, /^[0-9a-f]{7,40}$/, r.file);
    assert.match(r.base, /^[0-9a-f]{64}$/, r.file);
    assert.match(r.current, /^[0-9a-f]{64}$/, r.file);
  }
});

test('each file matches its recorded hash; an edited file lists its edits', () => {
  for (const r of rows) {
    assert.strictEqual(sha(r.file), r.current, `${r.file} changed: record the edit in docs/COPIED.md`);
    if (r.edited === 'yes') assert.ok(r.current !== r.base && /[A-Z]\d+/.test(r.edits), `${r.file}: edits by row`);
    else assert.strictEqual(r.current, r.base, `${r.file} is marked unedited`);
  }
});
