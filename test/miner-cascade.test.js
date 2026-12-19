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

// ---- O2d: buildSequences ----
const { buildSequences } = require('../miner-cascade');
// planted fixture: p01-p10 have a (2020-03-01) then b (2020-03-09), p11 only a, p12 only a rare c, p13 has a undated, p14 has a at month precision only
const FIX = [];
for (let i = 1; i <= 10; i++) FIX.push(R(`p${String(i).padStart(2, '0')}`, 'S', 'a', '2020-03-01'), R(`p${String(i).padStart(2, '0')}`, 'T', 'b', '2020-03-09'));
FIX.push(R('p11', 'S', 'a', '2020-03-01'), R('p12', 'S', 'c', '2020-03-01'), R('p13', 'S', 'a', null), R('p13', 'T', 'b', null), R('p14', 'S', 'a', '2020-03', { t_precision: 'month' }), R('unknown', 'S', 'a', '2020-03-01'));
const idOf = (p) => parseInt(String(p).replace(/\D/g, '') || '0', 10);
function fakeDb(rows, log = []) {   // buckets by patient number, like a real split: each patient in exactly one bucket
  const mine = (v) => rows.filter((r) => r.patient && r.patient !== 'unknown' && idOf(r.patient) % v[0] === v[1]);
  return { log, query: async (text, v) => {
    log.push(text.includes('count(DISTINCT') ? 'counts' : 'rows');
    const rs = mine(v);
    if (text.includes('count(DISTINCT')) {
      const per = new Map(); for (const r of rs) { const k = `${r.system}|${r.code}`; if (!per.has(k)) per.set(k, new Set()); per.get(k).add(r.patient); }
      const n = new Set(rs.map((r) => r.patient)).size;
      return { rows: [...per].map(([k, s]) => ({ system: k.split('|')[0], code: k.split('|')[1], patients: s.size, n })) };
    }
    return { rows: rs.filter((r) => v[2].some((s, i) => s === r.system && v[3][i] === r.code)) };
  } };
}
const BP = { min_patients: 5 };
const canon = (r) => r.sequences.map((s) => JSON.stringify(s)).sort();

test('O2d: the planted fixture gives the planted sequences, once per patient, and counts add up', async () => {
  const r = await buildSequences(fakeDb(FIX), 'o2dtest', BP, { buckets: 3 });
  assert.deepStrictEqual([r.ok, r.status, r.n, r.kept.map((k) => [k.element, k.patients])], [true, null, 14, [['S|a', 13], ['T|b', 11]]]);   // c has 1 patient: pruned (and not named)
  assert.deepStrictEqual([r.n_sequences, r.no_steps_patients, r.dropped], [11, 2, 1]);   // p14 (month only) and p13 (undated) have no step; p11 has a one-step sequence
  const ab = r.sequences.filter((s) => s.length === 2 && s[0].elements[0] === 'S|a' && s[1].elements[0] === 'T|b');
  assert.strictEqual(ab.length, 10);
  assert.deepStrictEqual(ab[0], [{ elements: ['S|a'], t: '2020-03-01', t_precision: 'day' }, { elements: ['T|b'], t: '2020-03-09', t_precision: 'day' }]);
  assert.deepStrictEqual([r.n_events, r.n_episodes, r.undated_events, r.coarse_episodes, r.coarse_events], [24, 22, 2, 1, 1]);   // 20 + 1 + 2 + 1 events of the kept elements (c and the non-patient are not read); episodes: 20 + 1 dated, 1 coarse
  assert.ok(!/p\d\d|unknown/.test(JSON.stringify(r)));   // no patient id anywhere
});

test('O2d: the answer does not depend on the number of buckets', async () => {
  const one = await buildSequences(fakeDb(FIX), 'o2dtest', BP, { buckets: 1 }), many = await buildSequences(fakeDb(FIX), 'o2dtest', BP, { buckets: 7 });
  assert.deepStrictEqual(canon(one), canon(many));
  for (const k of ['n', 'n_events', 'n_episodes', 'undated_events', 'coarse_episodes', 'no_steps_patients', 'n_sequences']) assert.strictEqual(one[k], many[k], k);
});

test('O2d: progress is numbers only, counts then rows, and ends at the total', async () => {
  const seen = [];
  await buildSequences(fakeDb(FIX), 'o2dtest', BP, { buckets: 3, onProgress: (p) => seen.push(p) });
  assert.deepStrictEqual(seen[0], { phase: 'counts', done: 0, total: 6 });
  assert.deepStrictEqual(seen[seen.length - 1], { phase: 'rows', done: 6, total: 6 });
  assert.ok(seen.every((p) => Object.values(p).every((v) => typeof v === 'number' || typeof v === 'string')) && seen.some((p) => p.phase === 'counts' && p.done === 3));
});

test('O2d: cancel stops between chunks and returns no sequences', async () => {
  const db = fakeDb(FIX); let calls = 0;
  const r = await buildSequences(db, 'o2dtest', BP, { buckets: 4, shouldStop: () => ++calls > 2 });
  assert.deepStrictEqual([r.ok, r.stopped, r.status, r.sequences, r.kept], [false, true, 'stopped', [], []]);
  assert.strictEqual(db.log.length, 2);
  const late = await buildSequences(fakeDb(FIX), 'o2dtest', BP, { buckets: 2, shouldStop: (() => { let n = 0; return () => ++n > 3; })() });   // stops in the rows pass
  assert.deepStrictEqual([late.stopped, late.sequences], [true, []]);
});

test('O2d: too few patients, or no frequent element, gives insufficient_data and reads no rows', async () => {
  const db = fakeDb(FIX), few = await buildSequences(db, 'o2dtest', { ...BP, min_eligible: 100 }, { buckets: 2 });
  assert.deepStrictEqual([few.ok, few.status, few.reasons, few.sequences, db.log.includes('rows')], [false, 'insufficient_data', ['too_few_patients'], [], false]);
  const none = await buildSequences(fakeDb(FIX), 'o2dtest', { min_patients: 50 }, { buckets: 2 });
  assert.deepStrictEqual([none.ok, none.status, none.reasons, none.n], [false, 'insufficient_data', ['no_frequent_elements'], 14]);
});

test('O2d: bad parameters or batch are refused before any query', async () => {
  const db = fakeDb(FIX);
  await assert.rejects(buildSequences(db, 'o2dtest', {}, {}), /min_patients/);
  await assert.rejects(buildSequences(db, 'o2dtest', { min_patients: 5, episode_gap: { Condition: 0 } }, {}), /episode_gap/);
  await assert.rejects(buildSequences(db, 'bad;name', BP, {}), /batch/i);
  await assert.rejects(buildSequences({}, 'o2dtest', BP, {}), /query/);
  await assert.rejects(buildSequences(db, 'o2dtest', BP, { buckets: 0 }), /buckets/);
  assert.strictEqual(db.log.length, 0);
});

test('O2d on PostgreSQL: the same planted fixture, 1 bucket and 4 buckets give the same sequence database', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  try {
    await pool.query('DROP TABLE IF EXISTS cce_o2dtest');
    await pool.query('CREATE TABLE cce_o2dtest (patient text, encounter text, resource text, system text, code text, t text, t_kind text, t_precision text)');
    for (const r of FIX) await pool.query('INSERT INTO cce_o2dtest (patient, resource, system, code, t, t_precision) VALUES ($1, $2, $3, $4, $5, $6)', [r.patient, r.resource, r.system, r.code, r.t, r.t_precision]);
    const one = await buildSequences(pool, 'o2dtest', BP, { buckets: 1 }), four = await buildSequences(pool, 'o2dtest', BP, { buckets: 4 });
    assert.deepStrictEqual(canon(one), canon(four));
    assert.deepStrictEqual([four.ok, four.n, four.n_sequences, four.no_steps_patients, four.kept.map((k) => k.element)], [true, 14, 11, 2, ['S|a', 'T|b']]);
    assert.deepStrictEqual([four.n_events, four.undated_events, four.coarse_episodes], [24, 2, 1]);
  } finally { await pool.query('DROP TABLE IF EXISTS cce_o2dtest').catch(() => {}); await pool.end(); }
});

// ---- O3a: holds, the reference matcher ----
const { holds, endPositions } = require('../miner-cascade');
const D = (n) => { const d = new Date(Date.UTC(2020, 0, 1) + (n - 1) * 86400000); return d.toISOString().slice(0, 10); };   // day 1 = 2020-01-01
const St = (day, ...elements) => ({ elements, t: D(day), t_precision: 'day' });

test('O3a holds: order, not at the same time, repeats need two steps', () => {
  assert.ok(holds([St(1, 'a'), St(5, 'b')], ['a', 'b']));
  assert.ok(!holds([St(1, 'b'), St(5, 'a')], ['a', 'b']));          // wrong order
  assert.ok(!holds([St(1, 'a', 'b')], ['a', 'b']) && !holds([St(1, 'a', 'b')], ['b', 'a']));   // one step is one time: neither order
  assert.ok(!holds([St(1, 'a')], ['a', 'a']) && holds([St(1, 'a'), St(9, 'a')], ['a', 'a']));
  assert.ok(holds([St(1, 'a'), St(5, 'x'), St(9, 'b'), St(20, 'c')], ['a', 'b', 'c']));          // other steps in between are fine
  assert.ok(holds([St(3, 'a', 'z')], ['a']) && !holds([], ['a']) && !holds([St(1, 'x')], ['a']));
});

test('O3a holds: a maximum gap, and a late match after an early one that broke the gap', () => {
  const P = ['a', 'b'];
  assert.ok(holds([St(1, 'a'), St(31, 'b')], P, { max_gap_days: 30 }) && !holds([St(1, 'a'), St(32, 'b')], P, { max_gap_days: 30 }));   // inclusive
  assert.ok(holds([St(1, 'a'), St(100, 'a'), St(110, 'b')], P, { max_gap_days: 30 }));          // the first a is too far, the second holds
  // the earliest b is not the one that works: a(1) b(5) b(30) c(60), gap 35
  const seq = [St(1, 'a'), St(5, 'b'), St(30, 'b'), St(60, 'c')];
  assert.ok(holds(seq, ['a', 'b', 'c'], { max_gap_days: 35 }));
  assert.ok(!holds(seq, ['a', 'b', 'c'], { max_gap_days: 29 }));                                 // b(30) to c(60) is 30 days
  assert.ok(!holds([St(1, 'a'), St(5, 'b'), St(50, 'b'), St(80, 'c')], ['a', 'b', 'c'], { max_gap_days: 35 }));   // every route breaks the gap somewhere
});

test('O3a holds: a minimum gap, and instants on one day (gap 0)', () => {
  assert.ok(!holds([St(1, 'a'), St(5, 'b')], ['a', 'b'], { min_gap_days: 7 }) && holds([St(1, 'a'), St(10, 'b')], ['a', 'b'], { min_gap_days: 7 }));
  assert.ok(holds([St(1, 'a'), St(10, 'b')], ['a', 'b'], { min_gap_days: 9, max_gap_days: 9 }));
  const inst = (t, e) => ({ elements: [e], t, t_precision: 'instant' });
  const same = [inst('2020-03-01T10:00:00Z', 'a'), inst('2020-03-01T12:00:00Z', 'b')];
  assert.ok(holds(same, ['a', 'b']) && holds(same, ['a', 'b'], { max_gap_days: 0 }) && !holds(same, ['a', 'b'], { min_gap_days: 1 }));
});

test('O3a endPositions: every step where the whole pattern can end', () => {
  const seq = [St(1, 'a'), St(5, 'b'), St(30, 'b'), St(60, 'c')];
  assert.deepStrictEqual(endPositions(seq, ['a', 'b']), [1, 2]);
  assert.deepStrictEqual(endPositions(seq, ['a', 'b'], { max_gap_days: 10 }), [1]);   // b(30) is 29 days after a
  assert.deepStrictEqual(endPositions(seq, ['a', 'b', 'c']), [3]);
  assert.deepStrictEqual(endPositions(seq, ['c', 'a']), []);
});

test('O3a holds: bad input is refused, not guessed', () => {
  assert.throws(() => holds('x', ['a']), /list of steps/);
  assert.throws(() => holds([St(1, 'a')], []), /pattern/);
  assert.throws(() => holds([St(1, 'a')], ['a', '']), /pattern/);
  assert.throws(() => holds([{ elements: [], t: D(1) }], ['a']), /sequence\[0\]/);
  assert.throws(() => holds([St(5, 'a'), St(1, 'b')], ['a']), /later than/);
  assert.throws(() => holds([St(1, 'a'), St(1, 'b')], ['a']), /later than/);   // same day, same precision: one step, not two
  assert.throws(() => holds([St(1, 'a')], ['a'], { max_gap_days: -1 }), /max_gap_days/);
  assert.throws(() => holds([St(1, 'a')], ['a'], { min_gap_days: 1.5 }), /min_gap_days/);
  assert.throws(() => holds([St(1, 'a')], ['a'], { min_gap_days: 5, max_gap_days: 2 }), /not be below/);
  assert.throws(() => holds([{ elements: ['a'], t: '2020-01-01', t_precision: 'month' }, St(40, 'b')], ['a', 'b'], { max_gap_days: 9 }), /day precision/);
});

// ---- O3b: prefixSpan ----
const { prefixSpan } = require('../miner-cascade');
const T = (...elements) => ({ elements });
const rep = (n, f) => Array.from({ length: n }, f);
const show = (r) => r.patterns.map((x) => `${x.pattern.join('>')}:${x.patients}`);

test('O3b: planted cascade a, b, c: every frequent ordered pattern, counted by patients', () => {
  const seqs = [...rep(8, () => [T('a'), T('b'), T('c')]), ...rep(2, () => [T('a'), T('b')]), ...rep(2, () => [T('b'), T('a')])];
  const r = prefixSpan(seqs, { min_patients: 5, max_length: 4 });
  assert.deepStrictEqual(show(r), ['a:12', 'b:12', 'c:8', 'a>b:10', 'a>c:8', 'b>c:8', 'a>b>c:8']);
  assert.deepStrictEqual([r.n, r.min_patients, r.max_length, r.patterns[6].length], [12, 5, 4, 3]);   // b>a (2 patients) is not there
});

test('O3b: the minimum is never under 5, and max_length stops the growth', () => {
  const seqs = [...rep(8, () => [T('a'), T('b'), T('c')]), ...rep(3, () => [T('b'), T('a')])];
  assert.ok(!show(prefixSpan(seqs, { min_patients: 1, max_length: 4 })).includes('b>a:3'));   // 3 patients: under 5 whatever the parameter says
  assert.strictEqual(prefixSpan(seqs, { min_patients: 1, max_length: 4 }).min_patients, 5);
  assert.strictEqual(prefixSpan(seqs, { min_patients: 9, max_length: 4 }).patterns.some((x) => x.patients < 9), false);
  assert.ok(prefixSpan(seqs, { min_patients: 5, max_length: 2 }).patterns.every((x) => x.length <= 2));
  assert.deepStrictEqual(show(prefixSpan(seqs, { min_patients: 5, max_length: 1 })), ['a:11', 'b:11', 'c:8']);
});

test('O3b: a patient counts once; same-step elements are not in order; repeats need two steps', () => {
  const many = [T('a'), T('b'), T('a'), T('b'), T('a'), T('b')];   // many occurrences, one patient
  assert.deepStrictEqual(show(prefixSpan(rep(5, () => many), { min_patients: 5, max_length: 2 })).filter((x) => x.includes('>')), ['a>a:5', 'a>b:5', 'b>a:5', 'b>b:5']);
  assert.deepStrictEqual(show(prefixSpan(rep(5, () => [T('a', 'b')]), { min_patients: 5, max_length: 3 })), ['a:5', 'b:5']);   // one step: no a>b, no b>a, no a>a
  assert.deepStrictEqual(show(prefixSpan(rep(5, () => [T('a'), T('a')]), { min_patients: 5, max_length: 3 })), ['a:5', 'a>a:5']);
  assert.deepStrictEqual(show(prefixSpan(rep(5, () => [T('a'), T('a'), T('a')]), { min_patients: 5, max_length: 3 })).slice(-1), ['a>a>a:5']);
});

test('O3b: no sequences, or only empty ones, give no patterns', () => {
  assert.deepStrictEqual(prefixSpan([], { min_patients: 5, max_length: 3 }).patterns, []);
  assert.deepStrictEqual([prefixSpan(rep(9, () => []), { min_patients: 5, max_length: 3 }).patterns, prefixSpan(rep(9, () => []), { min_patients: 5, max_length: 3 }).n], [[], 9]);
});

test('O3b: checked against holds on pseudo-random patients: exactly the patterns with at least the minimum, each with the holds count', () => {
  let seed = 12345; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const ALPHA = ['a', 'b', 'c', 'd'];
  const seqs = rep(70, () => rep(rnd(7), (_, k) => St(1 + k * 3, ...new Set(rep(1 + rnd(2), () => ALPHA[rnd(4)])))));
  const min = 6, r = prefixSpan(seqs, { min_patients: min, max_length: 3 });
  const all = [];
  const gen = (prefix) => { if (prefix.length) all.push(prefix); if (prefix.length < 3) for (const e of ALPHA) gen([...prefix, e]); };
  gen([]);
  const want = all.map((pt) => ({ pt, n: seqs.filter((sq) => holds(sq, pt)).length })).filter((x) => x.n >= min);
  assert.ok(want.length > 20 && want.some((x) => x.pt.length === 3));   // the fixture is rich enough to mean something
  assert.deepStrictEqual(r.patterns.map((x) => [x.pattern.join('>'), x.patients]).sort(), want.map((x) => [x.pt.join('>'), x.n]).sort());
});

test('O3b: the same patients in any order give the same answer', () => {
  const seqs = [...rep(6, () => [T('a'), T('b')]), ...rep(6, () => [T('b'), T('c'), T('a')]), ...rep(5, () => [T('c')])];
  const A = prefixSpan(seqs, { min_patients: 5, max_length: 3 }), B = prefixSpan([...seqs].reverse(), { min_patients: 5, max_length: 3 });
  assert.deepStrictEqual(A, B);
});

test('O3b: bad input is refused', () => {
  assert.throws(() => prefixSpan('x', { min_patients: 5, max_length: 3 }), /list/);
  assert.throws(() => prefixSpan([], { max_length: 3 }), /min_patients/);
  assert.throws(() => prefixSpan([], { min_patients: 5 }), /max_length/);
  assert.throws(() => prefixSpan([], { min_patients: 5, max_length: 0 }), /max_length/);
  assert.throws(() => prefixSpan([], { min_patients: 5, max_length: 11 }), /max_length/);
  assert.throws(() => prefixSpan(['x'], { min_patients: 5, max_length: 3 }), /sequences\[0\]/);
  assert.throws(() => prefixSpan([[{ elements: [''] }]], { min_patients: 5, max_length: 3 }), /sequences\[0\]\[0\]/);
  assert.throws(() => prefixSpan([[{ elements: 'a' }]], { min_patients: 5, max_length: 3 }), /element names/);
});

// ---- O3c: prefixSpan with min_gap_days and max_gap_days ----
const countHolds = (seqs, pt, gp) => seqs.filter((sq) => holds(sq, pt, gp)).length;

test('O3c: a late match after a broken early one still counts (every end position is kept)', () => {
  // a at day 1, b at day 2 and day 20, c at day 25: with max gap 10 the early b breaks (2 to 25 is 23 days), the late b holds (20 to 25 is 5)
  const seq = [St(1, 'a'), St(2, 'b'), St(20, 'b'), St(25, 'c')];
  const seqs = rep(6, () => seq);
  const g = { max_gap_days: 19 };
  const r = prefixSpan(seqs, { min_patients: 5, max_length: 3, ...g });
  assert.ok(show(r).includes('a>b:6') && show(r).includes('b>c:6'));
  // earliest-end only would pick the b of day 2 (23 days from c) and lose the pattern; the b of day 20 is 19 days from a and 5 from c
  assert.strictEqual(countHolds(seqs, ['a', 'b', 'c'], g), 6);
  assert.ok(show(r).includes('a>b>c:6'));
  assert.ok(!show(prefixSpan(seqs, { min_patients: 5, max_length: 3, max_gap_days: 18 })).includes('a>b>c:6'));   // 18: day 1 to the late b is 19, too far
});

test('O3c: the same fixture with a gap that breaks every match gives no cascade', () => {
  const seqs = rep(6, () => [St(1, 'a'), St(2, 'b'), St(20, 'b'), St(25, 'c')]);
  const r = prefixSpan(seqs, { min_patients: 5, max_length: 3, max_gap_days: 3 });
  assert.deepStrictEqual(show(r).filter((x) => x.includes('>')), ['a>b:6']);   // a to the early b (1 day); no b>c (5 days from day 20), no a>c (24 days)
  assert.strictEqual(countHolds(seqs, ['a', 'b', 'c'], { max_gap_days: 3 }), 0);
});

test('O3c: min_gap_days drops pairs that are too close; equal times are one step, never a pair', () => {
  const near = rep(6, () => [St(1, 'a'), St(3, 'b')]), far = rep(6, () => [St(1, 'a'), St(40, 'b')]);
  const r = prefixSpan([...near, ...far], { min_patients: 5, max_length: 2, min_gap_days: 10 });
  assert.deepStrictEqual([show(r).filter((x) => x.includes('>')), r.min_gap_days, r.max_gap_days], [['a>b:6'], 10, null]);
  const same = rep(6, () => [St(1, 'a', 'b')]);   // a and b on one day: one step
  assert.deepStrictEqual(show(prefixSpan(same, { min_patients: 5, max_length: 2, min_gap_days: 0, max_gap_days: 30 })), ['a:6', 'b:6']);
  const edge = rep(6, () => [St(1, 'a'), St(11, 'b')]);   // exactly 10 days: both limits are inclusive
  assert.deepStrictEqual(show(prefixSpan(edge, { min_patients: 5, max_length: 2, min_gap_days: 10, max_gap_days: 10 })).filter((x) => x.includes('>')), ['a>b:6']);
  assert.deepStrictEqual(show(prefixSpan(edge, { min_patients: 5, max_length: 2, min_gap_days: 11 })).filter((x) => x.includes('>')), []);
});

test('O3c: no gap parameter gives the O3b answer and no gap fields in the result', () => {
  const seqs = [...rep(8, () => [T('a'), T('b'), T('c')]), ...rep(2, () => [T('b'), T('a')])];
  const r = prefixSpan(seqs, { min_patients: 5, max_length: 3 });
  assert.ok(!('min_gap_days' in r) && !('max_gap_days' in r));
  assert.deepStrictEqual(show(r), ['a:10', 'b:10', 'c:8', 'a>b:8', 'a>c:8', 'b>c:8', 'a>b>c:8']);
});

test('O3c: checked against holds with gaps on pseudo-random patients: every pattern, patient by patient', () => {
  let seed = 987; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const ALPHA = ['a', 'b', 'c', 'd'];
  const mk = () => rep(90, () => { let day = 1; return rep(rnd(7), () => { day += 1 + rnd(9); return St(day, ...new Set(rep(1 + rnd(2), () => ALPHA[rnd(4)]))); }); });
  for (const gp of [{ max_gap_days: 6 }, { min_gap_days: 4 }, { min_gap_days: 3, max_gap_days: 9 }, { max_gap_days: 0 }, { min_gap_days: 0, max_gap_days: 25 }]) {
    const seqs = mk(), min = 5;
    const r = prefixSpan(seqs, { min_patients: min, max_length: 3, ...gp });
    const all = [];
    const gen = (prefix) => { if (prefix.length) all.push(prefix); if (prefix.length < 3) for (const e of ALPHA) gen([...prefix, e]); };
    gen([]);
    const want = all.map((pt) => [pt.join('>'), countHolds(seqs, pt, gp)]).filter((x) => x[1] >= min).sort();
    assert.deepStrictEqual(r.patterns.map((x) => [x.pattern.join('>'), x.patients]).sort(), want, JSON.stringify(gp));
  }
  // the fixture must be rich: a gap run with length 3 patterns
  const rich = prefixSpan(mk(), { min_patients: 5, max_length: 3, max_gap_days: 12 });
  assert.ok(rich.patterns.some((x) => x.length === 3));
});

test('O3c: the same patients in any order give the same answer with a gap', () => {
  const seqs = [...rep(6, () => [St(1, 'a'), St(4, 'b'), St(30, 'c')]), ...rep(6, () => [St(2, 'b'), St(9, 'a')])];
  const gp = { min_patients: 5, max_length: 3, min_gap_days: 1, max_gap_days: 10 };
  assert.deepStrictEqual(prefixSpan(seqs, gp), prefixSpan([...seqs].reverse(), gp));
});

test('O3c: bad gap input and unusable times are refused, not guessed', () => {
  const ok = { min_patients: 5, max_length: 3 };
  assert.throws(() => prefixSpan([], { ...ok, max_gap_days: -1 }), /max_gap_days/);
  assert.throws(() => prefixSpan([], { ...ok, min_gap_days: 1.5 }), /min_gap_days/);
  assert.throws(() => prefixSpan([], { ...ok, min_gap_days: 5, max_gap_days: 2 }), /not be below/);
  assert.throws(() => prefixSpan([[T('a')]], { ...ok, max_gap_days: 5 }), /time t/);   // no time, a gap asked for
  assert.throws(() => prefixSpan([[St(5, 'a'), St(1, 'b')]], { ...ok, max_gap_days: 5 }), /later than/);
  const coarse = rep(6, () => [{ elements: ['a'], t: '2020-01-01', t_precision: 'month' }, St(40, 'b')]);
  assert.throws(() => prefixSpan(coarse, { ...ok, max_gap_days: 9 }), /day precision/);
});

// ---- O3d: cascadeTree ----
const { cascadeTree } = require('../miner-cascade');
const pats = (tr) => tr.nodes.map((n) => n.pattern.join('>'));
const nodeOf = (tr, pt) => tr.nodes.find((n) => n.pattern.join('>') === pt);

test('O3d planted: obesity, then HTN, then CKD is one three-step cascade; noise is not chained', () => {
  const OB = 'S|obesity', HT = 'S|htn', CK = 'S|ckd', NO = 'S|rash', ZZ = 'S|flu';
  const seqs = [
    ...rep(20, () => [T(OB), T(HT), T(CK)]),
    ...rep(10, () => [T(OB), T(HT)]),
    ...rep(4, () => [T(NO), T(OB)]),   // 4 patients: under the minimum, never a node
    ...rep(30, (_, i) => (i % 2 ? [T(ZZ)] : [])),   // frequent alone, but chained to nothing
  ];
  const tr = cascadeTree(prefixSpan(seqs, { min_patients: 5, max_length: 4 }));
  assert.deepStrictEqual(tr.cascades.map((id) => tr.nodes.find((n) => n.id === id).pattern), [[OB, HT, CK]]);
  assert.ok(pats(tr).includes(`${OB}>${HT}`) && nodeOf(tr, `${OB}>${HT}>${CK}`).patients === 20 && nodeOf(tr, `${OB}>${HT}`).patients === 30);
  assert.ok(!pats(tr).some((n) => n.includes(NO)));   // 4 patients: not there
  assert.ok(!pats(tr).some((n) => n.includes(ZZ) && n.includes('>')));   // flu has patients, but no ordered pair
  assert.deepStrictEqual([tr.truncated, tr.n_patterns], [false, pats(tr).length]);
});

test('O3d: parent links, children, branching (shared prefix)', () => {
  const seqs = [...rep(6, () => [T('a'), T('b'), T('c')]), ...rep(6, () => [T('a'), T('b'), T('d')])];
  const tr = cascadeTree(prefixSpan(seqs, { min_patients: 5, max_length: 3 }));
  const ab = nodeOf(tr, 'a>b'), abc = nodeOf(tr, 'a>b>c'), abd = nodeOf(tr, 'a>b>d'), a = nodeOf(tr, 'a');
  assert.deepStrictEqual([abc.parent, abd.parent, ab.parent], [ab.id, ab.id, a.id]);
  assert.deepStrictEqual([ab.children.sort(), ab.branching, abc.branching, a.parent], [[abc.id, abd.id].sort(), true, false, null]);
  assert.deepStrictEqual(tr.cascades.sort(), [abc.id, abd.id].sort());   // a>c, b>d and the like are inside these, not separate cascades
  assert.deepStrictEqual(tr.roots.map((id) => tr.nodes.find((n) => n.id === id).pattern.join()), ['a', 'b', 'c', 'd']);
});

test('O3d: ids are stable and the order of the input does not matter', () => {
  const ps = prefixSpan([...rep(6, () => [T('a'), T('b')]), ...rep(7, () => [T('b'), T('c')])], { min_patients: 5, max_length: 3 });
  const A = cascadeTree(ps), B = cascadeTree({ patterns: [...ps.patterns].reverse() });
  assert.deepStrictEqual(A, B);
  assert.deepStrictEqual(A.nodes.map((n) => n.id), A.nodes.map((_, i) => `c${i + 1}`));
});

test('O3d: max_patterns keeps the shortest first, every kept node has its parent, truncated says so', () => {
  const ps = prefixSpan(rep(6, () => [T('a'), T('b'), T('c')]), { min_patients: 5, max_length: 3 });   // 7 patterns
  const tr = cascadeTree(ps, { max_patterns: 4 });
  assert.deepStrictEqual([tr.nodes.length, tr.truncated, tr.n_patterns, tr.max_patterns], [4, true, 7, 4]);
  assert.ok(tr.nodes.every((n) => n.parent === null || tr.nodes.some((o) => o.id === n.parent)));
  assert.ok(tr.nodes.slice(0, 3).every((n) => n.length === 1));
  assert.strictEqual(cascadeTree(ps, { max_patterns: 7 }).truncated, false);
  assert.strictEqual(cascadeTree(ps).max_patterns, 500);
});

test('O3d: counts are masked (under 5 shows <5, PD-10); the exact count stays in the owner field', () => {
  const tr = cascadeTree([{ pattern: ['a'], length: 1, patients: 12 }, { pattern: ['a', 'b'], length: 2, patients: 3 }]);
  assert.deepStrictEqual([nodeOf(tr, 'a').patients_shown, nodeOf(tr, 'a>b').patients_shown, nodeOf(tr, 'a>b').patients], [12, '<5', 3]);
});

test('O3d: bad input is refused, not guessed', () => {
  assert.throws(() => cascadeTree('x'), /list/);
  assert.throws(() => cascadeTree([], { max_patterns: 0 }), /max_patterns/);
  assert.throws(() => cascadeTree([{ pattern: [], patients: 5 }]), /patterns\[0\]/);
  assert.throws(() => cascadeTree([{ pattern: ['a'], patients: -1 }]), /patients/);
  assert.throws(() => cascadeTree([{ pattern: ['a'], patients: 5 }, { pattern: ['a'], patients: 6 }]), /twice/);
  assert.throws(() => cascadeTree([{ pattern: ['a', 'b'], patients: 5 }]), /no parent/);
  assert.deepStrictEqual(cascadeTree([]).nodes, []);
});
