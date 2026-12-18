// Rows C3a and C3b tests: association candidates (pure) and the pair count SQL (fake pool; PostgreSQL part needs SMOKE_DATABASE_URL). Run: node --test test/miner-assoc.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { candidates, pairCountsQuery, countsOf, pairCounts, MAX_ELEMENTS, HARD_MAX } = require('../miner-assoc');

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

test('the module opens no connection, file or network by itself (the pool is passed in)', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'miner-assoc.js'), 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n');
  assert.ok(!/require\('(pg|fs|http|https|child_process)'\)|fetch\(/.test(src));
});

const PAIR = { a: { system: 'http://snomed.info/sct', code: '44054006' }, b: { system: 'http://loinc.org', code: '4548-4' } };

test('C3b: the count SQL is one parameterised SELECT on the batch table; codes are values, not text in the SQL', () => {
  const q = pairCountsQuery('demo_1', PAIR);
  assert.deepStrictEqual(q.values, ['http://snomed.info/sct', '44054006', 'http://loinc.org', '4548-4']);
  assert.ok(q.text.includes('FROM cce_demo_1') && /\$1/.test(q.text) && /\$4/.test(q.text));
  assert.ok(!q.text.includes('44054006') && !q.text.includes('loinc'));
  assert.ok(!/INSERT|UPDATE|DELETE|DROP|TRUNCATE|CREATE|ALTER|;/i.test(q.text));
  assert.ok(/GROUP BY patient/.test(q.text) && !/\bpatient\b\s*,\s*t\b/.test(q.text.split('FROM')[0].replace('SELECT patient', '')));
  assert.ok(/'unknown'/.test(q.text) && /btrim\(patient\)/.test(q.text));
  const outCols = q.text.slice(q.text.lastIndexOf('SELECT count')).match(/AS (\w+)/g).map((x) => x.slice(3));
  assert.deepStrictEqual(outCols, ['n', 'both', 'a_only', 'b_only', 'neither']);   // no patient column in the answer
});

test('C3b: a bad batch, pair or unsupported part is refused before any SQL', () => {
  for (const f of [() => pairCountsQuery('x; DROP TABLE y', PAIR), () => pairCountsQuery('', PAIR), () => pairCountsQuery('demo', null), () => pairCountsQuery('demo', { a: PAIR.a }),
    () => pairCountsQuery('demo', { a: PAIR.a, b: PAIR.a }), () => pairCountsQuery('demo', { ...PAIR, window: { days: 30 } }),
    () => pairCountsQuery('demo', { a: { ...PAIR.a, value_rule: { op: '>=', value: 6.5, unit: '%' } }, b: PAIR.b }), () => pairCountsQuery('demo', { a: PAIR.a, b: { ...PAIR.b, min_episodes: 2 } })]) assert.throws(f, (e) => e.code === 'invalid');
});

test('C3b: countsOf checks the cells add up and are whole numbers; pairCounts returns only the five counts', async () => {
  assert.deepStrictEqual(countsOf({ n: '10', both: '2', a_only: 3, b_only: 1, neither: 4 }), { n: 10, both: 2, a_only: 3, b_only: 1, neither: 4 });
  for (const row of [null, { n: 10, both: 2, a_only: 3, b_only: 1, neither: 3 }, { n: 10, both: -1, a_only: 3, b_only: 4, neither: 4 }, { n: 1.5, both: 0, a_only: 0, b_only: 0, neither: 1.5 }, { n: 1 }]) assert.throws(() => countsOf(row), (e) => e.code === 'invalid');
  let got;
  const db = { query: async (text, values) => { got = { text, values }; return { rows: [{ n: 6, both: 1, a_only: 2, b_only: 1, neither: 2, patient: 'p-secret' }] }; } };
  const r = await pairCounts(db, 'demo', PAIR);
  assert.deepStrictEqual(r, { n: 6, both: 1, a_only: 2, b_only: 1, neither: 2 });
  assert.strictEqual(got.values.length, 4);
});

// PostgreSQL: needs SMOKE_DATABASE_URL (a throwaway database). Not run when it is not set.
const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP miner-assoc PG: SMOKE_DATABASE_URL is not set, the count SQL was not checked on PostgreSQL.');
test('C3b on PostgreSQL: patients counted once, cells add up, no-patient rows ignored', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS cce_c3btest');
    await pool.query('CREATE TABLE cce_c3btest (patient text, system text, code text)');
    const rows = [['p1', 'S', 'a'], ['p1', 'S', 'a'], ['p1', 'T', 'b'], ['p2', 'S', 'a'], ['p3', 'T', 'b'], ['p4', 'S', 'z'], ['unknown', 'S', 'a'], ['', 'T', 'b'], [null, 'S', 'a']];
    for (const r of rows) await pool.query('INSERT INTO cce_c3btest VALUES ($1, $2, $3)', r);
    const r = await pairCounts(pool, 'c3btest', { a: { system: 'S', code: 'a' }, b: { system: 'T', code: 'b' } });
    assert.deepStrictEqual(r, { n: 4, both: 1, a_only: 1, b_only: 1, neither: 1 });
  } finally { await pool.query('DROP TABLE IF EXISTS cce_c3btest').catch(() => {}); await pool.end(); }
});
