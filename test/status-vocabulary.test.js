// Row F5 safety test: "Human Verified" can only be produced with the reviewer, time, version and run id, and the words appear in no other place.
// Run: node --test test/status-vocabulary.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { lifecycle, LABELS } = require('../registry');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const SKIP = new Set(['node_modules', 'test', 'docs', 'plan', 'tracker', '.git', '.github']);
function sources(dir = '') {   // every shipped .js, .html and .json file (tests, docs and tracker files talk about the label, they do not show it)
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) return SKIP.has(e.name) ? [] : sources(rel);
    return /\.(js|html|json)$/.test(e.name) && e.name !== 'package-lock.json' ? [rel] : [];
  });
}
const WORDS = /human[\s_\-]*verified/gi;   // also human_verified, HumanVerified, human-verified
const count = (s) => (s.match(WORDS) || []).length;

test('the words appear only in registry.js (the label list and the one place that returns it) and in the UI note that says what they mean', () => {
  const found = {};
  for (const f of sources()) { const n = count(read(f)); if (n) found[f.split(path.sep).join('/')] = n; }
  assert.deepStrictEqual(found, { 'index.html': 1, 'registry.js': 2 }, 'a new place that can show the label must be reviewed, then added here');
  const html = read('index.html');
  const at = html.search(WORDS);
  assert.match(html.slice(html.lastIndexOf('<p', at), html.indexOf('</p>', at)), /^<p id="rv-tl-note" class="hint">.*not a regulatory or clinical-governance approval\./s);
});

test('registry.js returns the label in one place only, after the human-decision filter, with the pinned basis', () => {
  const src = read('registry.js');
  assert.strictEqual((src.match(/label:\s*'Human Verified'/g) || []).length, 1);
  assert.match(src, /\.filter\(\(d\) => d && d\.version === version && whole\(d\) && \['verified', 'rejected', 'needs_investigation'\]\.includes\(d\.decision\)\)/);
  assert.match(src, /return \{ label: 'Human Verified', basis: pinned\(d\) \}/);
  assert.match(src, /const pinned = \(d\) => \(\{ decision: d\.decision, reviewer: d\.reviewer, decided_at: d\.created_at, version: d\.version, evidence_id: String\(d\.evidence_id\) \}\)/);
  const whole = src.match(/const whole = .*/)[0];
  for (const need of ['text(d.reviewer)', 'd.created_at', 'Number.isInteger(d.version)', 'd.evidence_id']) assert.ok(whole.includes(need), `whole() checks ${need}`);
  assert.ok(LABELS.includes('Human Verified'));
});

test('the UI shows the word Verified only as a decision choice, in the timeline outcome (with who, when, version and run on the row), and in two fixed texts', () => {
  const html = read('index.html');
  const allowed = ['<option value="verified">Verified</option>', "verified: 'Verified'", 'Verified (limitations acknowledged)', 'Verifying needs the limitations tick.', 'Your decision is added to the record and is never edited. The reviewer is your sign-in. Verifying needs'];
  const strip = (str, list) => list.reduce((r, x) => r.split(x).join(''), str);
  const rest = strip(html, allowed).replace(WORDS, '');
  assert.ok(!/Verified/.test(rest), 'unexpected status text: ' + (rest.match(/.{0,60}Verified.{0,60}/) || [''])[0]);
  const code = strip(rest, ['value="verified"', "'verified'", 'not verified citations', 'Recompute verified patterns', "verified: ''"]);   // comparisons in code, a fixed phrase and the AI note
  assert.ok(!/verified/i.test(code), 'unexpected verified wording: ' + (code.match(/.{0,60}verified.{0,60}/i) || [''])[0]);
  // the timeline row that can say Verified always has the reviewer, time, version and run in its other cells
  const row = html.match(/all\.push\(\{ at: ms\(d\.created_at\), kind: 'Human'[^\n]*/)[0];
  for (const k of ['v: d.version', 'run: String(d.evidence_id)', 'by: text(d.reviewer)', 'at: ms(d.created_at)']) assert.ok(row.includes(k), k);
  assert.match(html, /!text\(d\.reviewer\) \|\| ms\(d\.created_at\) === null \|\| !Number\.isInteger\(d\.version\) \|\| !has\(d\.evidence_id\)/);
});

const RUN = [{ id: '5' }];
const D = (o) => ({ version: 2, evidence_id: '5', decision: 'verified', reviewer: 'sita@example.org', created_at: '2026-12-03T09:00:00.000Z', ...o });
const label = (d) => lifecycle({ version: 2, evidence: RUN, reviews: { human: [d] } });

test('a verification missing the reviewer, a real time, the version or the run id never becomes Human Verified', () => {
  assert.strictEqual(label(D()).label, 'Human Verified');
  const bad = [
    { reviewer: undefined }, { reviewer: null }, { reviewer: '' }, { reviewer: '   ' }, { reviewer: 7 },
    { created_at: undefined }, { created_at: null }, { created_at: '' }, { created_at: 'not a date' }, { created_at: 'yesterday' },
    { version: undefined }, { version: null }, { version: '2' }, { version: 2.5 }, { version: 1 }, { version: 3 },
    { evidence_id: undefined }, { evidence_id: null }, { evidence_id: '' }, { evidence_id: '  ' },
    { decision: 'Verified' }, { decision: 'human_verified' }, { decision: 'approved' }, { decision: undefined }];
  for (const o of bad) assert.notStrictEqual(label(D(o)).label, 'Human Verified', JSON.stringify(o));
  assert.notStrictEqual(lifecycle({ version: 2, evidence: RUN, reviews: { human: [null, 5, 'verified', {}, []] } }).label, 'Human Verified');
});

test('every Human Verified result carries the reviewer, time, version and run id of the decision it rests on', () => {
  const runs = [[{ id: '5' }], [{ id: '4' }, { id: '5' }]];
  for (const evidence of runs) for (const human of [[D()], [D({ decision: 'rejected', created_at: '2026-12-01T00:00:00.000Z' }), D({ created_at: '2026-12-02T00:00:00.000Z' })], [D({ id: 1 }), D({ id: 2, reviewer: 'avi@example.org', created_at: '2026-12-03T10:00:00.000Z' })]]) {
    const r = lifecycle({ version: 2, evidence, reviews: { human } });
    assert.strictEqual(r.label, 'Human Verified');
    for (const k of ['reviewer', 'decided_at', 'version', 'evidence_id']) assert.ok(r.basis[k] !== undefined && r.basis[k] !== null && String(r.basis[k]).trim() !== '', k);
    assert.ok(Number.isInteger(r.basis.version) && Number.isFinite(new Date(r.basis.decided_at).getTime()));
  }
});

test('a verification does not survive a newer run, changed data, a later rejection or a newer version without a new decision', () => {
  const two = [{ id: '5' }, { id: '6' }];
  assert.strictEqual(lifecycle({ version: 2, evidence: two, reviews: { human: [D()] } }).label, 'Revalidation Required');
  assert.strictEqual(lifecycle({ version: 2, evidence: RUN, reviews: { human: [D()], data_changed: true } }).label, 'Revalidation Required');
  assert.strictEqual(lifecycle({ version: 2, evidence: RUN, reviews: { human: [D(), D({ decision: 'rejected', created_at: '2026-12-04T00:00:00.000Z' })] } }).label, 'Rejected');
  assert.notStrictEqual(lifecycle({ version: 3, evidence: RUN, reviews: { human: [D()] } }).label, 'Human Verified');
});
