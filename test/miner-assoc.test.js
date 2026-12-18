// Row C3a tests: association candidates from a dictionary. Pure, no database. Run: node --test test/miner-assoc.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { candidates, MAX_ELEMENTS, HARD_MAX } = require('../miner-assoc');

const row = (code, patients, system = 'S', resource = 'Condition') => ({ resource, system, code, display: `d${code}`, count: patients * 2, patients });
const P = { min_exposed: 20 };
const names = (r) => r.candidates.map((c) => c.a.code + c.b.code);

test('all pairs, unordered, a is the smaller key, best-supported first, ties by key', () => {
  const r = candidates([row('c', 30), row('a', 50), row('b', 50)], { mode: 'all' }, P);
  assert.deepStrictEqual(names(r), ['ab', 'ac', 'bc']);
  assert.deepStrictEqual(r.candidates[0], { a: { system: 'S', code: 'a' }, b: { system: 'S', code: 'b' }, patients_a: 50, patients_b: 50 });
  assert.deepStrictEqual([r.total_pairs, r.truncated, r.elements_considered, r.elements_dropped], [3, false, 3, 0]);
});

test('the min_exposed pre-filter comes from the parameters: low elements start no pair and are counted', () => {
  const dict = [row('a', 50), row('b', 19), row('c', 20)];
  assert.deepStrictEqual(names(candidates(dict, { mode: 'all' }, P)), ['ac']);
  assert.strictEqual(candidates(dict, { mode: 'all' }, P).elements_skipped_low, 1);
  assert.deepStrictEqual(names(candidates(dict, { mode: 'all' }, { min_exposed: 10 })), ['ac', 'ab', 'bc']);
  assert.deepStrictEqual(candidates(dict, { mode: 'all' }, { min_exposed: 60 }).candidates, []);
});

test('the same code in two resource types is one element with its largest count; the same code in another system is another element', () => {
  const r = candidates([row('a', 30, 'S', 'Condition'), row('a', 45, 'S', 'Observation'), row('a', 40, 'T'), row('b', 25)], { mode: 'all' }, P);
  assert.strictEqual(r.total_pairs, 3);
  assert.strictEqual(r.candidates.find((c) => c.a.code === 'a' && c.a.system === 'S' && c.b.code === 'b').patients_a, 45);
});

test('group scope pairs only members of one group, skips unknown members, and tests a shared pair once', () => {
  const dict = [row('a', 50), row('b', 40), row('c', 30), row('d', 25)];
  const g = (...cs) => cs.map((code) => ({ system: 'S', code }));
  assert.deepStrictEqual(names(candidates(dict, { mode: 'groups', groups: [g('a', 'b'), g('c', 'd')] }, P)), ['ab', 'cd']);
  assert.deepStrictEqual(names(candidates(dict, { mode: 'groups', groups: [g('a', 'b', 'c'), g('b', 'c', 'd')] }, P)), ['ab', 'ac', 'bc', 'bd', 'cd']);
  assert.deepStrictEqual(names(candidates(dict, { mode: 'groups', groups: [g('a', 'zzz', 'b')] }, P)), ['ab']);
});

test('the cap keeps the best-supported pairs and says it truncated; the element cap drops the fewest-patient elements', () => {
  const dict = ['a', 'b', 'c', 'd'].map((c, i) => row(c, 100 - i));
  const r = candidates(dict, { mode: 'all' }, P, { max_candidates: 2 });
  assert.deepStrictEqual([names(r), r.total_pairs, r.truncated], [['ab', 'ac'], 6, true]);
  const many = Array.from({ length: MAX_ELEMENTS + 5 }, (_, i) => row(`x${String(i).padStart(4, '0')}`, 1000 - i));
  const big = candidates(many, { mode: 'all' }, P, { max_candidates: 10 });
  assert.deepStrictEqual([big.elements_considered, big.elements_dropped, big.total_pairs], [MAX_ELEMENTS, 5, (MAX_ELEMENTS * (MAX_ELEMENTS - 1)) / 2]);
});

test('same input gives the same output; the input is not changed', () => {
  const dict = [row('b', 40), row('a', 50), row('c', 30)], copy = JSON.stringify(dict);
  assert.deepStrictEqual(candidates(dict, { mode: 'all' }, P), candidates([...dict].reverse(), { mode: 'all' }, P));
  assert.strictEqual(JSON.stringify(dict), copy);
});

test('bad input is refused with a plain error and bad rows are ignored', () => {
  const dict = [row('a', 50), row('b', 40), { system: 'S', code: 'c' }, null, { system: '', code: 'd', patients: 40 }];
  assert.strictEqual(candidates(dict, { mode: 'all' }, P).total_pairs, 1);
  for (const f of [() => candidates('x', { mode: 'all' }, P), () => candidates(dict, { mode: 'all' }, { min_exposed: 0 }), () => candidates(dict, { mode: 'all' }, P, { max_candidates: HARD_MAX + 1 }),
    () => candidates(dict, { mode: 'some' }, P), () => candidates(dict, { mode: 'groups', groups: [] }, P), () => candidates(dict, { mode: 'groups', groups: [[{ system: 'S', code: 'a' }]] }, P),
    () => candidates(dict, { mode: 'groups', groups: [[{ system: 'S' }, { system: 'S', code: 'a' }]] }, P)]) assert.throws(f, (e) => e.code === 'invalid');
});

test('the module has no database, network or file access', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'miner-assoc.js'), 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n');
  assert.ok(!/require\('(pg|fs|http|https|child_process)'\)|fetch\(|\.query\(/.test(src));
});
