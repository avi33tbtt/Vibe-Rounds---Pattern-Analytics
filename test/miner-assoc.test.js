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

const { applyCellRule } = require('../miner-assoc');
const { MIN_CELL } = require('../cascade-strength');
const cnt = (both, a_only, b_only, neither) => ({ n: both + a_only + b_only + neither, both, a_only, b_only, neither });
const RP = { min_exposed: 20, min_cell: 5 };

test('C3c: enough exposed patients and no small cell: ready for statistics, cells handed on, table shown in full', () => {
  const r = applyCellRule(cnt(10, 20, 30, 40), RP);
  assert.deepStrictEqual([r.ok, r.status, r.reasons], [true, null, []]);
  assert.deepStrictEqual(r.cells, { a: 10, b: 20, c: 30, d: 40 }); assert.deepStrictEqual(r.table, { a: 10, b: 20, c: 30, d: 40 }); assert.deepStrictEqual([r.n, r.exposed], [100, 30]);
});

test('C3c: a cell under 5 gives insufficient_data, no cells for statistics, a hidden table cell and no total that would give it away', () => {
  for (const [c, cell] of [[cnt(4, 26, 30, 40), 'a'], [cnt(20, 4, 30, 40), 'b'], [cnt(20, 20, 0, 40), 'c'], [cnt(20, 20, 30, 1), 'd']]) {
    const r = applyCellRule(c, RP);
    assert.deepStrictEqual([r.ok, r.status, r.cells, r.n, r.exposed], [false, 'insufficient_data', null, null, null]);
    assert.ok(r.reasons.includes('small_cell')); assert.strictEqual(r.table[cell], '<5');
    for (const k of Object.keys(r.table)) if (k !== cell) assert.ok(r.table[k] === '<5' || Number.isInteger(r.table[k]));
  }
  const r = applyCellRule(cnt(4, 26, 30, 40), RP);
  assert.deepStrictEqual(r.table, { a: '<5', b: 26, c: 30, d: 40 });
  assert.ok(!JSON.stringify(r).includes('100'), 'the total must not be in the answer when a cell is hidden');
});

test('C3c: too few exposed patients is insufficient_data too, with its own reason, even when every cell is 5 or more', () => {
  const r = applyCellRule(cnt(6, 10, 30, 40), RP);   // exposed 16 < 20
  assert.deepStrictEqual([r.status, r.reasons, r.cells], ['insufficient_data', ['too_few_exposed'], null]);
  assert.strictEqual(applyCellRule(cnt(10, 10, 30, 40), RP).ok, true);   // exposed exactly 20
});

test('C3c: the minimum cell parameter can raise the bar but never lower it below 5; the parameter is not hard-coded', () => {
  assert.strictEqual(applyCellRule(cnt(7, 30, 30, 40), { min_exposed: 20, min_cell: 10 }).status, 'insufficient_data');
  assert.strictEqual(applyCellRule(cnt(7, 30, 30, 40), { min_exposed: 20, min_cell: 10 }).table.a, 7);   // 7 is not shown as hidden (PD-10 hides only under 5)
  assert.strictEqual(applyCellRule(cnt(3, 30, 30, 40), { min_exposed: 20, min_cell: 1 }).status, 'insufficient_data');
  assert.strictEqual(applyCellRule(cnt(3, 30, 30, 40), { min_exposed: 20 }).min_cell, MIN_CELL);
  assert.strictEqual(applyCellRule(cnt(10, 10, 30, 40), { min_exposed: 21 }).status, 'insufficient_data');
});

test('C3c: unmasked (owner view) shows real numbers but the status and the withheld cells stay the same', () => {
  const r = applyCellRule(cnt(4, 26, 30, 40), RP, { mask: false });
  assert.deepStrictEqual([r.status, r.cells, r.table.a, r.n], ['insufficient_data', null, 4, 100]);
});

test('C3c: bad counts or parameters are refused', () => {
  for (const f of [() => applyCellRule(null, RP), () => applyCellRule({ n: 5, both: 1, a_only: 1, b_only: 1, neither: 1 }, RP), () => applyCellRule(cnt(10, 10, 30, 40), {}),
    () => applyCellRule(cnt(10, 10, 30, 40), { min_exposed: 20, min_cell: 0 })]) assert.throws(f, (e) => e.code === 'invalid');
});

const { assocStats, erfc } = require('../miner-assoc');
const { fisherExact } = require('../stats');
const ready = (both, a_only, b_only, neither, p = { min_exposed: 20 }) => applyCellRule(cnt(both, a_only, b_only, neither), p);
const near = (x, y, tol) => assert.ok(Math.abs(x - y) <= tol, `${x} vs ${y}`);

test('C4a: hand-checked measures for a=20 b=10 c=5 d=45 (n 80): support .25, confidence 2/3, lift 2.1333, OR 18, CI 5.44 to 59.5, Fisher p', () => {
  const s = assocStats(ready(20, 10, 5, 45));
  near(s.support, 0.25, 1e-12); near(s.confidence, 2 / 3, 1e-12); near(s.lift, (2 / 3) / (25 / 80), 1e-12); near(s.lift, 2.13333, 1e-5); assert.strictEqual(s.odds_ratio, 18);
  near(s.or_ci95[0], 5.4443, 1e-3); near(s.or_ci95[1], 59.51, 0.1);
  assert.deepStrictEqual([s.p_method, s.haldane_corrected, s.direction, s.n], ['fisher_exact', false, 'positive', 80]);
  assert.strictEqual(s.p, fisherExact(20, 10, 5, 45)); assert.ok(s.p > 0 && s.p < 1e-5);
});

test('C4a: with every cell 10 or more the p value is the normal approximation of the log odds ratio (a=60 b=40 c=40 d=60: OR 2.25, z 2.8091, p 0.0049673)', () => {
  const s = assocStats(ready(60, 40, 40, 60));
  assert.strictEqual(s.p_method, 'normal_log_odds_ratio'); near(s.odds_ratio, 2.25, 1e-12); near(s.p, 0.0049673319, 2e-9);
  near(s.or_ci95[0], Math.exp(Math.log(2.25) - 1.959964 * 0.288675), 1e-3);
});

test('C4a: a negative association is labelled, and a null table gives OR 1 and p 1', () => {
  const neg = assocStats(ready(10, 40, 40, 10)); assert.strictEqual(neg.direction, 'negative'); assert.ok(neg.lift < 1 && neg.odds_ratio < 1);
  const nul = assocStats(ready(25, 25, 25, 25)); near(nul.odds_ratio, 1, 1e-12); near(nul.p, 1, 1e-9); near(nul.lift, 1, 1e-12);
});

test('C4a: a ready pair has no zero cell (the small-cell rule keeps cells at 5 or more), so the Haldane correction is not used', () => {
  assert.strictEqual(assocStats(ready(5, 25, 25, 45, { min_exposed: 20 })).haldane_corrected, false);
});

test('C4a: erfc matches known values and keeps a tiny p tiny', () => {
  near(erfc(0), 1, 1e-7); near(erfc(1), 0.157299207, 2e-8); near(erfc(-1), 1.842700793, 2e-7);
  const tiny = erfc(7 / Math.SQRT2); assert.ok(Math.abs(tiny / 2.5596250878e-12 - 1) < 2e-6, String(tiny));
});

test('C4a: a pair that is not ready is refused, not worked out', () => {
  for (const x of [ready(4, 26, 30, 40), ready(6, 10, 30, 40), null, { ok: true }, { ok: false, cells: { a: 10, b: 10, c: 10, d: 10 } }]) assert.throws(() => assocStats(x), (e) => e.code === 'invalid');
});

const { adjustRun } = require('../miner-assoc');
const { bhFdr } = require('../stats');
const rdy = (p, name) => ({ pair: name, rule: { ok: true, status: null, reasons: [] }, stats: { p } });
const unrdy = (name, reasons = ['small_cell']) => ({ pair: name, rule: { ok: false, status: 'insufficient_data', reasons }, stats: null });

test('C4b: q is Benjamini-Hochberg over the tested pairs only, in input order; the test count is the number of tested pairs', () => {
  const items = [rdy(0.001, 'a'), rdy(0.04, 'b'), unrdy('c'), rdy(0.03, 'd'), rdy(0.5, 'e')];
  const r = adjustRun(items);
  assert.strictEqual(r.tests, 4);
  const want = bhFdr([0.001, 0.04, 0.03, 0.5]);   // by hand: 0.004, 0.0533, 0.0533, 0.5
  assert.deepStrictEqual([r.items[0].q, r.items[1].q, r.items[3].q, r.items[4].q], [want[0], want[1], want[2], want[3]]);
  near(r.items[0].q, 0.004, 1e-12); near(r.items[1].q, 0.04 * 4 / 3, 1e-12); near(r.items[3].q, 0.04 * 4 / 3, 1e-12); near(r.items[4].q, 0.5, 1e-12);
  assert.deepStrictEqual(r.items.map((x) => x.pair), ['a', 'b', 'c', 'd', 'e']);
});

test('C4b: untested pairs get q null, are listed with their reasons, and do not change the other q values or the test count', () => {
  const base = adjustRun([rdy(0.01, 'a'), rdy(0.02, 'b')]);
  const more = adjustRun([rdy(0.01, 'a'), unrdy('x', ['too_few_exposed']), rdy(0.02, 'b'), unrdy('y')]);
  assert.strictEqual(more.tests, 2);
  assert.deepStrictEqual([more.items[0].q, more.items[2].q], [base.items[0].q, base.items[1].q]);
  assert.deepStrictEqual([more.items[1].q, more.items[3].q], [null, null]);
  assert.deepStrictEqual(more.untested, [{ index: 1, pair: 'x', reasons: ['too_few_exposed'] }, { index: 3, pair: 'y', reasons: ['small_cell'] }]);
});

test('C4b: an empty run, a run with nothing tested, and one test all work; the input is not changed', () => {
  assert.deepStrictEqual(adjustRun([]), { tests: 0, items: [], untested: [] });
  const none = adjustRun([unrdy('x')]); assert.deepStrictEqual([none.tests, none.items[0].q, none.untested.length], [0, null, 1]);
  assert.strictEqual(adjustRun([rdy(0.2, 'a')]).items[0].q, 0.2);
  const items = [rdy(0.01, 'a'), unrdy('b')], copy = JSON.stringify(items); adjustRun(items); assert.strictEqual(JSON.stringify(items), copy);
});

test('C4b: q is never below p, never above 1, and a stronger raw p never gets a larger q', () => {
  const ps = [0.5, 0.0001, 0.2, 0.049, 0.9, 0.001], r = adjustRun(ps.map((p, i) => rdy(p, `p${i}`)));
  r.items.forEach((x, i) => assert.ok(x.q >= ps[i] && x.q <= 1));
  const byP = r.items.map((x, i) => [ps[i], x.q]).sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < byP.length; i++) assert.ok(byP[i][1] >= byP[i - 1][1]);
});

test('C4b: inconsistent items are refused: stats on a pair that failed the rule, a ready pair without stats, a bad p', () => {
  for (const x of [[{ pair: 'a', rule: { ok: false, reasons: ['small_cell'] }, stats: { p: 0.1 } }], [{ pair: 'a', rule: { ok: true, reasons: [] }, stats: null }], [rdy(1.5, 'a')], [{ pair: 'a' }], 'x', [null]])
    assert.throws(() => adjustRun(x), (e) => e.code === 'invalid');
});

const { assignStatus } = require('../miner-assoc');
const SP = { q_max: 0.05, lift_min: 1.5, lift_max: 0.67 };
const itm = (q, lift, name = 'x') => ({ pair: name, rule: { ok: true, status: null, reasons: [] }, stats: { lift, p: q }, q });
const st = (q, lift, params = SP) => assignStatus(itm(q, lift), params);

test('C4c: supported needs q below q_max and lift at or beyond a threshold, in either direction', () => {
  assert.deepStrictEqual(st(0.01, 2.4), { status: 'supported', q_ok: true, lift_ok: true, reasons: [] });
  assert.strictEqual(st(0.01, 0.4).status, 'supported');      // protective direction
  assert.strictEqual(st(0.049, 1.5).status, 'supported');     // lift exactly at lift_min counts
  assert.strictEqual(st(0.049, 0.67).status, 'supported');    // lift exactly at lift_max counts
});

test('C4c: weak when exactly one check passes, and it says which failed', () => {
  assert.deepStrictEqual(st(0.01, 1.2), { status: 'weak', q_ok: true, lift_ok: false, reasons: ['lift_between_thresholds'] });
  assert.deepStrictEqual(st(0.2, 3), { status: 'weak', q_ok: false, lift_ok: true, reasons: ['q_not_below_max'] });
  assert.strictEqual(st(0.2, 0.3).status, 'weak');
});

test('C4c: unsupported when neither passes', () => {
  assert.deepStrictEqual(st(0.2, 1.1), { status: 'unsupported', q_ok: false, lift_ok: false, reasons: ['q_not_below_max', 'lift_between_thresholds'] });
});

test('C4c: q equal to q_max is not below it; lift just inside the band does not pass', () => {
  assert.strictEqual(st(0.05, 2).q_ok, false);
  assert.strictEqual(st(0.01, 1.4999).lift_ok, false);
  assert.strictEqual(st(0.01, 0.6701).lift_ok, false);
});

test('C4c: a pair that failed the small-cell rule is insufficient_data with its reasons, whatever the thresholds', () => {
  const r = assignStatus({ pair: 'x', rule: { ok: false, status: 'insufficient_data', reasons: ['too_few_exposed', 'small_cell'] }, stats: null, q: null }, SP);
  assert.deepStrictEqual(r, { status: 'insufficient_data', q_ok: null, lift_ok: null, reasons: ['too_few_exposed', 'small_cell'] });
  assert.strictEqual(assignStatus({ pair: 'x', rule: { ok: false, reasons: [] }, stats: null }, { q_max: 1, lift_min: 1, lift_max: 1 }).status, 'insufficient_data');
});

test('C4c: the status follows the parameters only (nothing hard-coded): the same pair changes with them', () => {
  assert.strictEqual(st(0.03, 1.8, SP).status, 'supported');
  assert.strictEqual(st(0.03, 1.8, { ...SP, q_max: 0.01 }).status, 'weak');
  assert.strictEqual(st(0.03, 1.8, { ...SP, lift_min: 2 }).status, 'weak');
  assert.strictEqual(st(0.03, 1.8, { q_max: 0.01, lift_min: 2, lift_max: 0.5 }).status, 'unsupported');
});

test('C4c: works on adjustRun output end to end, and the result is only status data (no causal wording)', () => {
  const run = adjustRun([rdy(0.001, 'a'), rdy(0.5, 'b'), unrdy('c')]);
  run.items[0].stats.lift = 3; run.items[1].stats.lift = 1.1;
  const out = run.items.map((x) => assignStatus(x, SP));
  assert.deepStrictEqual(out.map((x) => x.status), ['supported', 'unsupported', 'insufficient_data']);
  assert.ok(!/caus/i.test(JSON.stringify(out)));
});

test('C4c: bad parameters or input are refused, not guessed', () => {
  const ok = itm(0.01, 2);
  for (const p of [undefined, {}, { q_max: 0, lift_min: 1.5, lift_max: 0.67 }, { q_max: 2, lift_min: 1.5, lift_max: 0.67 }, { q_max: 0.05, lift_min: 0.9, lift_max: 0.67 }, { q_max: 0.05, lift_min: 1.5, lift_max: 1.2 }, { q_max: 0.05, lift_min: 1.5 }, { q_max: '0.05', lift_min: 1.5, lift_max: 0.67 }])
    assert.throws(() => assignStatus(ok, p), (e) => e.code === 'invalid');
  for (const x of [null, 'x', {}, itm(null, 2), itm(1.5, 2), itm(0.01, NaN), itm(0.01, -1), { pair: 'a', rule: { ok: true, reasons: [] }, stats: null }, { pair: 'a', rule: { ok: false, reasons: [] }, stats: { lift: 2 }, q: 0.01 }])
    assert.throws(() => assignStatus(x, SP), (e) => e.code === 'invalid');
});
