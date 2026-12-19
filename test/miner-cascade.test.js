// Row O2a tests: episodeSequence (miner-cascade.js), pure. Run: node --test test/miner-cascade.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { episodeSequence } = require('../miner-cascade');

const E = (element, t, resource = 'Observation', t_precision = 'day') => ({ element, resource, t, t_precision: t === null ? null : t_precision });
const names = (r) => r.steps.map((s) => s.elements);

test('events are ordered by time into steps, whatever the input order', () => {
  const r = episodeSequence([E('c', '2020-03-09'), E('a', '2020-03-01'), E('b', '2020-03-05')]);
  assert.deepStrictEqual(names(r), [['a'], ['b'], ['c']]);
  assert.deepStrictEqual(r.steps.map((s) => s.t), ['2020-03-01', '2020-03-05', '2020-03-09']);
});

test('same time shares ONE step, a sorted set: same time is not before', () => {
  const r = episodeSequence([E('z', '2020-03-01'), E('a', '2020-03-01'), E('m', '2020-03-02')]);
  assert.deepStrictEqual(names(r), [['a', 'z'], ['m']]);
  assert.deepStrictEqual([r.steps[0].n_episodes, r.steps[1].n_episodes], [2, 1]);
});

test('instants on one day with different times are before and after, the same instant shares a step', () => {
  const I = (e, t) => E(e, t, 'Observation', 'instant');
  const r = episodeSequence([I('b', '2020-03-01T12:00:00Z'), I('a', '2020-03-01T10:00:00Z'), I('c', '2020-03-01T12:00:00Z')]);
  assert.deepStrictEqual(names(r), [['a'], ['b', 'c']]);
});

test('ten readings in a day are one episode; readings and episodes are counted apart', () => {
  const ten = Array.from({ length: 10 }, () => E('bp', '2020-03-01'));
  const r = episodeSequence([...ten, E('bp', '2020-03-05')]);   // gap 1 day (Observation): two episodes
  assert.deepStrictEqual(names(r), [['bp'], ['bp']]);
  assert.deepStrictEqual([r.steps[0].n_events, r.steps[1].n_events, r.n_events, r.n_episodes], [10, 1, 11, 2]);
});

test('episode gap: Condition 30 days by default, Observation 1, and the run can override', () => {
  const dx = [E('dm', '2020-03-01', 'Condition'), E('dm', '2020-03-20', 'Condition')];
  assert.strictEqual(episodeSequence(dx).steps.length, 1);   // 19 days apart, gap 30: one episode
  assert.strictEqual(episodeSequence(dx, { episode_gap: { Condition: 10 } }).steps.length, 2);
  const obs = [E('hb', '2020-03-01'), E('hb', '2020-03-03')];
  assert.strictEqual(episodeSequence(obs).steps.length, 2);
  assert.strictEqual(episodeSequence(obs, { default_gap: 5, episode_gap: { Observation: 5 } }).steps.length, 1);
});

test('undated and coarse events are counted, never dropped silently, and the parts add up', () => {
  const r = episodeSequence([E('a', '2020-03-01'), E('u', null), E('u', null), E('m', '2020-03', 'Observation', 'month'), E('y', '2019', 'Condition', 'year')]);
  assert.deepStrictEqual(names(r), [['a']]);
  assert.deepStrictEqual([r.undated_events, r.coarse_episodes, r.coarse_events, r.n_events], [2, 2, 2, 5]);
  assert.strictEqual(r.steps.reduce((s, x) => s + x.n_events, 0) + r.undated_events + r.coarse_events, r.n_events);
});

test('the stated precision wins over the text, and a missing one is read from the text', () => {
  const r = episodeSequence([{ element: 'a', resource: 'Observation', t: '2020-03-01', t_precision: null }, { element: 'b', resource: 'Observation', t: '2020-03', t_precision: null }]);
  assert.deepStrictEqual([names(r), r.coarse_episodes, r.steps[0].t_precision], [[['a']], 1, 'day']);
});

test('no events, no steps; no patient id is in the result', () => {
  const r = episodeSequence([]);
  assert.deepStrictEqual([r.steps, r.n_events, r.n_episodes], [[], 0, 0]);
  assert.ok(!JSON.stringify(episodeSequence([{ element: 'a', t: '2020-03-01', t_precision: 'day', patient: 'p99' }])).includes('p99'));
});

test('bad input is refused, not guessed', () => {
  assert.throws(() => episodeSequence('x'), /list/);
  assert.throws(() => episodeSequence([{ element: '' }]), /element/);
  assert.throws(() => episodeSequence([E('a', 5)]), /date text/);
  assert.throws(() => episodeSequence([null]), /object/);
  assert.throws(() => episodeSequence([], { episode_gap: { Condition: 0 } }), /episode_gap/);
  assert.throws(() => episodeSequence([], { default_gap: 1.5 }), /default_gap/);
  assert.throws(() => episodeSequence([], { episode_gap: 3 }), /episode_gap/);
});

// ---- O2b: frequent elements ----
const { elementPatientCountsQuery, elementCountsOf, elementPatientCounts, keepFrequent } = require('../miner-cascade');
const { mergeCounts } = require('../chunked');
const rowOf = (system, code, patients, n) => ({ system, code, patients, n });

test('O2b query: one bucket, parameterised, SELECT only, distinct patients, bucket values travel as parameters', () => {
  const q = elementPatientCountsQuery('o2btest', 3, 16);
  assert.deepStrictEqual(q.values, [16, 3]);
  assert.ok(/^SELECT /.test(q.text) && !/\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i.test(q.text));
  assert.ok(q.text.includes('cce_o2btest') && q.text.includes('count(DISTINCT patient)') && q.text.includes('hashtext'));
  assert.throws(() => elementPatientCountsQuery('bad;name', 0, 4), /batch/i);
  assert.throws(() => elementPatientCountsQuery('o2btest', 4, 4), /bucket/);
  assert.throws(() => elementPatientCountsQuery('o2btest', 0, 0), /buckets/);
});

test('O2b elementCountsOf: checked, and buckets add up with mergeCounts', () => {
  const a = elementCountsOf([rowOf('S', 'a', 3, 10), rowOf('S', 'b', 1, 10)]), b = elementCountsOf([rowOf('S', 'a', 4, 6), rowOf('T', 'c', 2, 6)]);
  assert.deepStrictEqual(a, { n: 10, elements: { 'S|a': 3, 'S|b': 1 } });
  assert.deepStrictEqual(mergeCounts(a, b), { n: 16, elements: { 'S|a': 7, 'S|b': 1, 'T|c': 2 } });
  assert.deepStrictEqual(elementCountsOf([]), { n: 0, elements: {} });
  assert.deepStrictEqual(elementCountsOf([rowOf('S', 'a', '3', '10')]).elements, { 'S|a': 3 });   // pg may give text
  assert.throws(() => elementCountsOf(null), /no rows/);
  assert.throws(() => elementCountsOf([rowOf('S', 'a', 11, 10)]), /more patients/);
  assert.throws(() => elementCountsOf([rowOf('S', 'a', 1, 10), rowOf('S', 'b', 1, 9)]), /disagree/);
  assert.throws(() => elementCountsOf([rowOf('S', 'a', 1, 10), rowOf('S', 'a', 2, 10)]), /repeats/);
  assert.throws(() => elementCountsOf([rowOf('S', 'a', 0, 10)]), /whole/);
});

test('O2b elementPatientCounts: runs the query on the pool it is given (fake pool)', async () => {
  const seen = [];
  const db = { query: async (text, values) => { seen.push(values); return { rows: [rowOf('S', 'a', 2, 5)] }; } };
  assert.deepStrictEqual(await elementPatientCounts(db, 'o2btest', 1, 4), { n: 5, elements: { 'S|a': 2 } });
  assert.deepStrictEqual(seen, [[4, 1]]);
});

test('O2b keepFrequent: low support is dropped, never below the minimum cell, shares and eligibility checked apart', () => {
  const c = { n: 100, elements: { 'S|a': 40, 'S|b': 7, 'S|c': 4, 'T|d': 7 } };
  const r = keepFrequent(c, { min_patients: 5 });
  assert.deepStrictEqual(r.kept.map((k) => [k.element, k.patients]), [['S|a', 40], ['S|b', 7], ['T|d', 7]]);   // most patients first, then name
  assert.deepStrictEqual([r.ok, r.dropped, r.min_patients, r.kept[2].system, r.kept[2].code], [true, 1, 5, 'T', 'd']);
  assert.strictEqual(keepFrequent(c, { min_patients: 1 }).kept.length, 3);   // a parameter under 5 is raised to 5 (PD-10)
  assert.strictEqual(keepFrequent(c, { min_patients: 8 }).kept.length, 1);
  assert.strictEqual(keepFrequent(c, { min_patients: 5, min_support: 0.1 }).kept.length, 1);   // 7 of 100 is under 10 percent
  const few = keepFrequent(c, { min_patients: 5, min_eligible: 200 });
  assert.deepStrictEqual([few.ok, few.status, few.reasons, few.kept, few.dropped], [false, 'insufficient_data', ['too_few_patients'], [], 4]);
  assert.ok(!JSON.stringify(r).includes('S|c') && r.kept.every((k) => k.patients >= 5) && typeof r.dropped === 'number');   // a dropped element is not named and its count is not shown
});

test('O2b keepFrequent: bad input is refused', () => {
  const c = { n: 10, elements: { 'S|a': 5 } };
  assert.throws(() => keepFrequent(c, {}), /min_patients/);
  assert.throws(() => keepFrequent(c, { min_patients: 5, min_support: 0 }), /min_support/);
  assert.throws(() => keepFrequent(c, { min_patients: 5, min_eligible: 0 }), /min_eligible/);
  assert.throws(() => keepFrequent({ n: 10, elements: { 'S|a': 11 } }, { min_patients: 5 }), /at most n/);
  assert.throws(() => keepFrequent({ n: 10, elements: { nobar: 5 } }, { min_patients: 5 }), /system\|code/);
  assert.throws(() => keepFrequent(null, { min_patients: 5 }), /counts/);
});

// PostgreSQL: needs SMOKE_DATABASE_URL (a throwaway database). The counts of every bucket, merged, must equal the unchunked answer and the counts worked out in JavaScript.
const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP miner-cascade PG: SMOKE_DATABASE_URL is not set, the element count SQL was not checked on PostgreSQL.');
test('O2b on PostgreSQL: distinct patients per element, merged over 4 buckets, equal the JavaScript count', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  const rows = [];   // [patient, system, code]
  for (let i = 1; i <= 30; i++) { const p = `p${String(i).padStart(2, '0')}`; rows.push([p, 'S', 'a'], [p, 'S', 'a']); if (i % 2) rows.push([p, 'S', 'b']); if (i % 5 === 0) rows.push([p, 'T', 'c']); }
  rows.push(['unknown', 'S', 'a'], ['', 'S', 'a'], [null, 'S', 'a'], ['p01', 'S', ''], ['p01', null, 'x']);   // not patients, or not an element
  try {
    await pool.query('DROP TABLE IF EXISTS cce_o2btest');
    await pool.query('CREATE TABLE cce_o2btest (patient text, system text, code text, t text, t_kind text, t_precision text)');
    for (const [p, s, c] of rows) await pool.query('INSERT INTO cce_o2btest (patient, system, code) VALUES ($1, $2, $3)', [p, s, c]);
    const merged = (buckets) => Promise.all(Array.from({ length: buckets }, (_, b) => elementPatientCounts(pool, 'o2btest', b, buckets))).then((l) => l.reduce((acc, x) => mergeCounts(acc, x)));
    const four = await merged(4), one = await merged(1);
    assert.deepStrictEqual(four, one);
    assert.deepStrictEqual(one, { n: 30, elements: { 'S|a': 30, 'S|b': 15, 'T|c': 6 } });
  } finally { await pool.query('DROP TABLE IF EXISTS cce_o2btest').catch(() => {}); await pool.end(); }
});

// ---- O2c: rows of the kept elements, per patient ----
const { sequenceRowsQuery, rowsByPatient } = require('../miner-cascade');
const KEPT = [{ system: 'S', code: 'a' }, { system: 'T', code: 'b' }];
const R = (patient, system, code, t, extra = {}) => ({ patient, system, code, t, t_precision: t === null ? null : 'day', resource: 'Observation', encounter: null, ...extra });

test('O2c query: one bucket, only the kept elements, parameterised, SELECT only', () => {
  const q = sequenceRowsQuery('o2ctest', KEPT, 3, 16);
  assert.deepStrictEqual(q.values, [16, 3, ['S', 'T'], ['a', 'b']]);
  assert.ok(/^SELECT /.test(q.text) && !/\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i.test(q.text));
  assert.ok(q.text.includes('cce_o2ctest') && q.text.includes('unnest($3::text[], $4::text[])') && q.text.includes('hashtext'));
  assert.ok(!q.text.includes("'S'") && !q.text.includes("'a'"));   // elements travel as values, never in the text
});

test('O2c query: refusals', () => {
  assert.throws(() => sequenceRowsQuery('bad;name', KEPT, 0, 4), /batch/i);
  assert.throws(() => sequenceRowsQuery('o2ctest', [], 0, 4), /elements/);
  assert.throws(() => sequenceRowsQuery('o2ctest', 'x', 0, 4), /elements/);
  assert.throws(() => sequenceRowsQuery('o2ctest', [{ system: 'S' }], 0, 4), /elements\[0\]/);
  assert.throws(() => sequenceRowsQuery('o2ctest', Array.from({ length: 1001 }, (_, i) => ({ system: 'S', code: `c${i}` })), 0, 4), /elements/);
  assert.throws(() => sequenceRowsQuery('o2ctest', KEPT, 4, 4), /bucket/);
});

test('O2c rowsByPatient: grouped per patient, ids not returned, not-patients skipped, counts given', () => {
  const g = rowsByPatient([R('p2', 'S', 'a', '2020-01-02'), R('p1', 'T', 'b', '2020-01-01', { encounter: 'e1' }), R('p1', 'S', 'a', null), R('unknown', 'S', 'a', '2020-01-01'), R('', 'S', 'a', '2020-01-01'), R(null, 'S', 'a', '2020-01-01')]);
  assert.deepStrictEqual([g.n_patients, g.n_events], [2, 3]);
  assert.deepStrictEqual(g.patients[0].map((e) => e.element), ['T|b', 'S|a']);   // p1 first (ids sorted), row order kept
  assert.deepStrictEqual(g.patients[0][0], { element: 'T|b', resource: 'Observation', t: '2020-01-01', t_precision: 'day', encounter_id: 'e1' });
  assert.ok(!('encounter_id' in g.patients[1][0]) && !/p1|p2/.test(JSON.stringify(g)));
  assert.deepStrictEqual(rowsByPatient([]), { patients: [], n_patients: 0, n_events: 0 });
});

test('O2c rowsByPatient: the events go straight into episodeSequence', () => {
  const g = rowsByPatient([R('p1', 'S', 'a', '2020-03-01'), R('p1', 'T', 'b', '2020-03-09'), R('p1', 'S', 'a', null)]);
  const r = episodeSequence(g.patients[0]);
  assert.deepStrictEqual([r.steps.map((s) => s.elements), r.undated_events, r.n_events], [[['S|a'], ['T|b']], 1, 3]);
});

test('O2c rowsByPatient: bad rows are refused', () => {
  assert.throws(() => rowsByPatient(null), /list/);
  assert.throws(() => rowsByPatient([null]), /object/);
  assert.throws(() => rowsByPatient([R('p1', '', 'a', null)]), /system and a code/);
  assert.throws(() => rowsByPatient([R('p1', 'S', 'a', 5)]), /date text/);
  assert.throws(() => rowsByPatient([R('p1', 'S', 'a', null, { resource: 5 })]), /resource/);
});

test('O2c on PostgreSQL: the 4 buckets together give exactly the kept elements of every patient, once', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  const rows = [];
  for (let i = 1; i <= 25; i++) { const p = `p${String(i).padStart(2, '0')}`; rows.push([p, 'Observation', 'S', 'a', `2020-0${1 + (i % 9)}-01`, 'day', i % 3 ? null : 'e1'], [p, 'Condition', 'T', 'b', null, null, null], [p, 'Observation', 'S', 'z', '2020-01-01', 'day', null]); }
  rows.push(['unknown', 'Observation', 'S', 'a', '2020-01-01', 'day', null], ['', 'Observation', 'S', 'a', '2020-01-01', 'day', null], [null, 'Observation', 'S', 'a', '2020-01-01', 'day', null]);
  try {
    await pool.query('DROP TABLE IF EXISTS cce_o2ctest');
    await pool.query('CREATE TABLE cce_o2ctest (patient text, encounter text, resource text, system text, code text, t text, t_kind text, t_precision text)');
    for (const [p, res, s, c, t, pr, enc] of rows) await pool.query('INSERT INTO cce_o2ctest (patient, resource, system, code, t, t_precision, encounter) VALUES ($1, $2, $3, $4, $5, $6, $7)', [p, res, s, c, t, pr, enc]);
    const got = [];
    for (let b = 0; b < 4; b++) { const q = sequenceRowsQuery('o2ctest', KEPT, b, 4); got.push(...rowsByPatient((await pool.query(q.text, q.values)).rows).patients); }
    assert.strictEqual(got.length, 25);
    assert.strictEqual(got.reduce((s, l) => s + l.length, 0), 50);   // a and b of every patient, no z, no non-patients
    assert.ok(got.every((l) => l.length === 2 && l[0].element === 'S|a' && l[1].element === 'T|b'));   // dated first, undated last
    assert.strictEqual(got.filter((l) => l[0].encounter_id === 'e1').length, 8);   // i % 3 === 0 for i = 3..24
  } finally { await pool.query('DROP TABLE IF EXISTS cce_o2ctest').catch(() => {}); await pool.end(); }
});
