// Rows C5a, C5b, C5c and C6 tests: the order classifier and the tally (pure), the planted fixture's obesity then HTN order, the count SQL (fake pool; PostgreSQL part needs SMOKE_DATABASE_URL) the small-cell rule on the ordered counts, and the direction statistics and status (with the planted fixture).
// Run: node --test test/miner-seq.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { classifyOrder, tallyOrder, dayNumber, seqCountsQuery, seqCountsOf, seqCounts, applyOrderCellRule, seqStats, seqStatus, CLASSES } = require('../miner-seq');
const { adjustRun } = require('../miner-assoc');
const { signTest } = require('../stats');
const { MIN_CELL } = require('../cascade-strength');

const at = (t, kind = 'onset', precision = 'day') => ({ t, kind, precision });
const inst = (t, kind = 'onset') => at(t, kind, 'instant');
const W = { window_days: 30 };
const cls = (a, b, p = W) => classifyOrder(a, b, p);

test('A then B, B then A, and neither, by whole days', () => {
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-02')), 'a_then_b');
  assert.strictEqual(cls(at('2018-01-02'), at('2018-01-01')), 'b_then_a');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-06-01')), 'neither');
  assert.strictEqual(cls(at('2018-06-01'), at('2018-01-01')), 'neither');
});

test('the window is inclusive: exactly window_days apart counts, one more day does not, in both directions', () => {
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-31')), 'a_then_b');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-02-01')), 'neither');
  assert.strictEqual(cls(at('2018-01-31'), at('2018-01-01')), 'b_then_a');
  assert.strictEqual(cls(at('2018-02-01'), at('2018-01-01')), 'neither');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-02'), { window_days: 1 }), 'a_then_b');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-03'), { window_days: 1 }), 'neither');
});

test('same calendar day is same_day, never before or after (PD-12), even for instants hours apart', () => {
  assert.strictEqual(cls(at('2018-03-05'), at('2018-03-05')), 'same_day');
  assert.strictEqual(cls(inst('2018-03-05T00:00:00.000Z'), inst('2018-03-05T23:59:59.000Z')), 'same_day');
  assert.strictEqual(cls(inst('2018-03-05T23:59:59.000Z'), inst('2018-03-06T00:00:01.000Z')), 'a_then_b');   // a second apart, two dates
  assert.strictEqual(cls(at('2018-03-05'), inst('2018-03-05T10:00:00.000Z')), 'same_day');                   // day and instant mix
});

test('a missing element or a missing time is no_time, whichever side', () => {
  for (const [a, b] of [[null, at('2018-01-01')], [at('2018-01-01'), null], [null, null], [{ t: null, kind: 'onset', precision: null }, at('2018-01-01')], [at('2018-01-01'), { t: null }], [undefined, undefined]])
    assert.strictEqual(cls(a, b), 'no_time');
});

test('different time kinds are never compared (kind_mismatch), even when the dates would give an order', () => {
  assert.strictEqual(cls(at('2018-01-01', 'onset'), at('2018-01-02', 'effective')), 'kind_mismatch');
  assert.strictEqual(cls(at('2018-01-01', 'recorded'), at('2018-01-01', 'effective')), 'kind_mismatch');
  assert.strictEqual(cls(at('2018-01-01', 'effective'), at('2018-01-02', 'effective')), 'a_then_b');
});

test('year or month precision is too_coarse on either side, and the check order is no_time, kind, coarse', () => {
  assert.strictEqual(cls(at('2018-01-01', 'onset', 'month'), at('2018-01-20')), 'too_coarse');
  assert.strictEqual(cls(at('2018-01-01'), at('2018-01-01', 'onset', 'year')), 'too_coarse');
  assert.strictEqual(cls(at('2018-01-01', 'onset', 'year'), at('2018-01-01', 'effective')), 'kind_mismatch');
  assert.strictEqual(cls(null, at('2018-01-01', 'onset', 'year')), 'no_time');
});

test('calendar edges: leap day, year end, and an instant counts by its UTC date', () => {
  assert.strictEqual(cls(at('2016-02-28'), at('2016-03-01'), { window_days: 2 }), 'a_then_b');   // 2 days across a leap day
  assert.strictEqual(cls(at('2017-02-28'), at('2017-03-01'), { window_days: 1 }), 'a_then_b');   // 1 day, no leap day
  assert.strictEqual(cls(at('2017-12-31'), at('2018-01-01'), { window_days: 1 }), 'a_then_b');
  assert.strictEqual(dayNumber('1970-01-02', 'x') - dayNumber('1970-01-01', 'x'), 1);
  assert.strictEqual(cls(inst('2018-01-01T23:30:00.000Z'), inst('2018-01-02T00:30:00.000Z')), 'a_then_b');
});

test('a bad window, kind, precision or date is refused, not guessed', () => {
  for (const p of [{}, { window_days: 0 }, { window_days: -3 }, { window_days: 1.5 }, { window_days: '30' }, null])
    assert.throws(() => cls(at('2018-01-01'), at('2018-01-02'), p), (e) => e.code === 'invalid');
  assert.throws(() => classifyOrder(at('2018-01-01'), at('2018-01-02')), (e) => e.code === 'invalid');   // no params at all
  for (const a of [{ t: '2018-01-01', kind: 'made-up', precision: 'day' }, { t: '2018-01-01', kind: 'onset', precision: 'hour' }, at('2018-02-30'), at('last week'), at('2018-13-01'), 'x', [1]])
    assert.throws(() => cls(a, at('2018-01-02')), (e) => e.code === 'invalid');
});

test('classifyOrder does not change its input and is the same each time', () => {
  const a = at('2018-01-01'), b = at('2018-01-09'), copy = JSON.stringify([a, b]);
  assert.strictEqual(cls(a, b), cls(a, b));
  assert.strictEqual(JSON.stringify([a, b]), copy);
});

test('tallyOrder counts every class, n and usable; unknown classes are refused', () => {
  assert.deepStrictEqual(tallyOrder([]), { ...Object.fromEntries(CLASSES.map((c) => [c, 0])), n: 0, usable: 0 });
  const t = tallyOrder(['a_then_b', 'a_then_b', 'b_then_a', 'same_day', 'neither', 'no_time', 'kind_mismatch', 'too_coarse', 'too_coarse']);
  assert.deepStrictEqual([t.a_then_b, t.b_then_a, t.same_day, t.neither, t.no_time, t.kind_mismatch, t.too_coarse, t.n, t.usable], [2, 1, 1, 1, 1, 1, 2, 9, 5]);
  for (const x of [['a_then_b', 'sideways'], 'a_then_b', null]) assert.throws(() => tallyOrder(x), (e) => e.code === 'invalid');
});

test('planted fixture: obesity then HTN within 10 years is A then B in all 12 patients that have both dated; the undated HTN is no_time', () => {
  const dir = path.join(__dirname, 'fixtures', 'planted');
  const X = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8')).entry.map((e) => e.resource).filter((r) => r.resourceType === 'Condition');
  const first = (code) => {
    const m = new Map();
    for (const r of res.filter((x) => x.code.coding[0].code === code)) {
      const p = r.subject.reference.replace('Patient/', ''), t = r.onsetDateTime || null;
      m.set(p, t === null ? { t: null, kind: 'onset', precision: null } : { t, kind: 'onset', precision: t.length === 10 ? 'day' : t.length === 7 ? 'month' : t.length === 4 ? 'year' : 'instant' });
    }
    return m;
  };
  const ob = first(X.codes.obesity.code), ht = first(X.codes.htn.code);
  const out = [...ob.keys()].filter((p) => ht.has(p)).map((p) => classifyOrder(ob.get(p), ht.get(p), { window_days: 3650 }));
  const t = tallyOrder(out);
  assert.strictEqual(t.a_then_b, X.order_obesity_before_htn.obesity_first);
  assert.strictEqual(t.b_then_a, X.order_obesity_before_htn.htn_first);
  assert.strictEqual(t.same_day, X.order_obesity_before_htn.same_time);
  assert.strictEqual(classifyOrder(ob.get('pp38') || null, ht.get(X.missing_date.patient), { window_days: 3650 }), 'no_time');
});

// ---- C5b: count SQL ----
const PAIR = { a: { system: 'S', code: 'a' }, b: { system: 'T', code: 'b' } };
const RUN = { window_days: 30 };
const row = (o = {}) => ({ n: 10, both_present: 6, a_then_b: 2, b_then_a: 1, same_day: 1, neither: 1, no_time: 1, kind_mismatch: 0, too_coarse: 0, ...o });

test('C5b: one parameterised SELECT on the batch table; codes and window are values, never text in the SQL', () => {
  const q = seqCountsQuery('demo_1', { a: { system: 'http://x.org/s', code: "a'; DROP TABLE y;--" }, b: PAIR.b }, RUN);
  assert.deepStrictEqual(q.values, ['http://x.org/s', "a'; DROP TABLE y;--", 'T', 'b', 30]);
  assert.ok(q.text.includes('FROM cce_demo_1') && /\$1/.test(q.text) && /\$5::int/.test(q.text));
  assert.ok(!/INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE/i.test(q.text) && !q.text.includes('DROP TABLE') && !q.text.includes('http://x.org'));
  assert.ok(q.text.trimStart().startsWith('WITH') && !q.text.includes(';'));
});

test('C5b: only counts leave the database: the answer columns are the nine counts, no patient, date or code', () => {
  const q = seqCountsQuery('demo', PAIR, RUN);
  const last = q.text.slice(q.text.lastIndexOf('SELECT (SELECT count(*)'));
  const cols = [...last.matchAll(/ AS (\w+)/g)].map((m) => m[1]);
  assert.deepStrictEqual(cols, ['n', 'both_present', ...CLASSES]);
});

test('C5b: same rules as C5a in the SQL: order of checks, day precision, inclusive window', () => {
  const t = seqCountsQuery('demo', PAIR, RUN).text;
  const at = (w) => t.indexOf(w);
  assert.ok(at("'no_time'") < at("'kind_mismatch'") && at("'kind_mismatch'") < at("'too_coarse'") && at("'too_coarse'") < at("'same_day'") && at("'same_day'") < at("'neither'"));
  assert.ok(t.includes('left(tb, 10)::date') && t.includes('> $5::int') && !t.includes('>= $5'));
});

test('C5b: bad batch, pair, value rule, pair window or window_days are refused', () => {
  const bads = [() => seqCountsQuery('x; DROP TABLE y', PAIR, RUN), () => seqCountsQuery('', PAIR, RUN), () => seqCountsQuery('demo', null, RUN), () => seqCountsQuery('demo', { a: PAIR.a }, RUN),
    () => seqCountsQuery('demo', { a: PAIR.a, b: PAIR.a }, RUN), () => seqCountsQuery('demo', { ...PAIR, window: { days: 30 } }, RUN),
    () => seqCountsQuery('demo', { a: { ...PAIR.a, value_rule: { op: '>=', value: 1 } }, b: PAIR.b }, RUN), () => seqCountsQuery('demo', { a: PAIR.a, b: { ...PAIR.b, min_episodes: 2 } }, RUN),
    () => seqCountsQuery('demo', PAIR), () => seqCountsQuery('demo', PAIR, {}), () => seqCountsQuery('demo', PAIR, { window_days: 0 }), () => seqCountsQuery('demo', PAIR, { window_days: '30' })];
  for (const f of bads) assert.throws(f, (e) => e.code === 'invalid');
});

test('C5b: seqCountsOf checks whole numbers, that the classes add up, and that both_present is not above n', () => {
  assert.deepStrictEqual(seqCountsOf(row()), row());
  assert.strictEqual(seqCountsOf(row({ n: '10', a_then_b: '2' })).a_then_b, 2);   // pg may hand back text
  for (const x of [null, row({ a_then_b: 3 }), row({ n: 5 }), row({ n: -1 }), row({ same_day: 1.5 }), row({ no_time: undefined }), row({ too_coarse: 'x' })]) assert.throws(() => seqCountsOf(x), (e) => e.code === 'invalid');
});

test('C5b: seqCounts runs the query on the pool it is given and returns only the counts', async () => {
  const calls = [], db = { query: async (text, values) => { calls.push({ text, values }); return { rows: [{ ...row(), patient: 'p1', t: '2018-01-01' }] }; } };
  const r = await seqCounts(db, 'demo', PAIR, RUN);
  assert.deepStrictEqual(r, row());
  assert.strictEqual(calls.length, 1); assert.deepStrictEqual(calls[0].values, ['S', 'a', 'T', 'b', 30]);
});

test('C5b: the module opens no connection, file or network by itself (the pool is passed in)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'miner-seq.js'), 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n');
  assert.ok(!/require\('(pg|fs|http|https|child_process)'\)|fetch\(/.test(src));
});

// PostgreSQL: needs SMOKE_DATABASE_URL (a throwaway database). The same rows go to the SQL and to classifyOrder; the two must agree class by class.
const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP miner-seq PG: SMOKE_DATABASE_URL is not set, the sequence count SQL was not checked on PostgreSQL.');
test('C5b on PostgreSQL: the counts equal classifyOrder over the first A and first B of every patient that has both', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  const A = { system: 'S', code: 'a' }, B = { system: 'T', code: 'b' };
  // [patient, element, t, kind, precision]; t null = no time
  const R = (p, e, t, kind = 'onset', prec = 'day') => [p, e, t, kind, t === null ? null : prec];
  const rows = [
    R('p01', 'a', '2018-01-01'), R('p01', 'b', '2018-01-10'),                                                  // a_then_b
    R('p02', 'a', '2018-01-10'), R('p02', 'b', '2018-01-01'),                                                  // b_then_a
    R('p03', 'a', '2018-03-05'), R('p03', 'b', '2018-03-05T23:00:00.000Z', 'onset', 'instant'),                // same_day
    R('p04', 'a', '2018-01-01'), R('p04', 'b', '2018-06-01'),                                                  // neither (too far)
    R('p05', 'a', null), R('p05', 'b', '2018-01-01'),                                                          // no_time
    R('p06', 'a', '2018-01-01', 'onset'), R('p06', 'b', '2018-01-02', 'effective'),                            // kind_mismatch
    R('p07', 'a', '2018-01-01', 'onset', 'month'), R('p07', 'b', '2018-01-20'),                                // too_coarse
    R('p08', 'a', '2018-05-01'), R('p08', 'a', '2018-01-01'), R('p08', 'a', null), R('p08', 'b', '2018-01-31'), R('p08', 'b', '2019-01-01'), // first A is Jan 1 (earlier row wins), exactly 30 days: a_then_b
    R('p09', 'a', '2018-01-01'),                                                                               // only A: not classified
    R('p10', 'b', '2018-01-01'),                                                                               // only B: not classified
    R('p11', 'z', '2018-01-01'),                                                                               // neither element
    R('unknown', 'a', '2018-01-01'), R('unknown', 'b', '2018-01-02'), ['', 'a', '2018-01-01', 'onset', 'day'], [null, 'b', '2018-01-01', 'onset', 'day'], // not patients
    R('p12', 'a', '2018-02-01'), R('p12', 'b', '2018-01-02'),                                                  // 30 days back: b_then_a
    R('p13', 'a', '2018-02-01'), R('p13', 'b', '2018-01-01')                                                   // 31 days back: neither
  ];
  const by = (p, e) => rows.filter((r) => r[0] === p && r[1] === e && r[0] !== null);
  const firstOf = (list) => { const d = list.filter((r) => r[2] !== null).sort((x, y) => (x[2].slice(0, 10) < y[2].slice(0, 10) ? -1 : x[2].slice(0, 10) > y[2].slice(0, 10) ? 1 : x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0)); const r = d[0] || list[0]; return { t: r[2], kind: r[3], precision: r[4] }; };
  try {
    await pool.query('DROP TABLE IF EXISTS cce_c5btest');
    await pool.query('CREATE TABLE cce_c5btest (patient text, system text, code text, t text, t_kind text, t_precision text)');
    for (const [p, e, t, k, pr] of rows) await pool.query('INSERT INTO cce_c5btest VALUES ($1, $2, $3, $4, $5, $6)', [p, e === 'b' ? 'T' : 'S', e, t, k, pr]);
    const got = await seqCounts(pool, 'c5btest', { a: A, b: B }, RUN);
    const patients = [...new Set(rows.map((r) => r[0]).filter((p) => p && p !== 'unknown'))];
    const want = tallyOrder(patients.filter((p) => by(p, 'a').length && by(p, 'b').length).map((p) => classifyOrder(firstOf(by(p, 'a')), firstOf(by(p, 'b')), RUN)));
    assert.strictEqual(got.n, patients.length);
    assert.strictEqual(got.both_present, want.n);
    for (const k of CLASSES) assert.strictEqual(got[k], want[k], k);
    assert.deepStrictEqual(CLASSES.map((k) => got[k]), [2, 2, 1, 2, 1, 1, 1]);   // a_then_b (p01, p08), b_then_a (p02, p12), same_day (p03), neither (p04, p13), no_time (p05), kind_mismatch (p06), too_coarse (p07)
  } finally { await pool.query('DROP TABLE IF EXISTS cce_c5btest').catch(() => {}); await pool.end(); }
});

// ---- C5c: small-cell rule on the ordered counts ----
const OP = { min_exposed: 20, min_cell: 5 };
const mk = (o = {}) => { const r = { n: 200, a_then_b: 30, b_then_a: 10, same_day: 8, neither: 12, no_time: 6, kind_mismatch: 5, too_coarse: 5, ...o }; r.both_present = CLASSES.reduce((s, k) => s + r[k], 0); return r; };

test('C5c: enough usable patients, a large key cell, no hidden class: ready, everything shown, cells handed on', () => {
  const r = applyOrderCellRule(mk(), OP);
  assert.deepStrictEqual([r.ok, r.status, r.reasons], [true, null, []]);
  assert.deepStrictEqual(r.table, { a_then_b: 30, b_then_a: 10, same_day: 8, neither: 12, no_time: 6, kind_mismatch: 5, too_coarse: 5 });
  assert.deepStrictEqual([r.n, r.both_present, r.usable, r.ordered], [200, 76, 60, 40]);
  assert.deepStrictEqual(r.cells, { a_then_b: 30, b_then_a: 10, same_day: 8, neither: 12 });
  assert.ok(Math.abs(r.unusable_share - 16 / 76) < 1e-12);
});

test('C5c: key cell (A then B plus B then A) under the minimum gives insufficient_data and no cells, with the hidden counts masked', () => {
  const r = applyOrderCellRule(mk({ a_then_b: 3, b_then_a: 1, same_day: 20, neither: 20 }), OP);
  assert.deepStrictEqual([r.ok, r.status, r.reasons, r.cells], [false, 'insufficient_data', ['small_key_cell'], null]);
  assert.deepStrictEqual([r.table.a_then_b, r.table.b_then_a], ['<5', '<5']);
  assert.deepStrictEqual([r.both_present, r.usable, r.ordered, r.unusable_share], [null, null, null, null]);
  assert.strictEqual(applyOrderCellRule(mk({ a_then_b: 2, b_then_a: 2, same_day: 20, neither: 20 }), OP).ok, false);   // 4 in all
  assert.strictEqual(applyOrderCellRule(mk({ a_then_b: 3, b_then_a: 2, same_day: 20, neither: 20 }), OP).ok, true);    // 5 in all: not under the minimum
});

test('C5c: a direction of 0 beside a large other one is not a small key cell (planted order 12 against 0): statistics may run, the 0 is masked in display', () => {
  const r = applyOrderCellRule(mk({ a_then_b: 12, b_then_a: 0, same_day: 4, neither: 8, no_time: 0, kind_mismatch: 0, too_coarse: 0 }), { min_exposed: 20 });
  assert.deepStrictEqual([r.ok, r.status, r.cells], [true, null, { a_then_b: 12, b_then_a: 0, same_day: 4, neither: 8 }]);
  assert.deepStrictEqual([r.table.a_then_b, r.table.b_then_a, r.table.same_day, r.table.no_time], [12, '<5', '<5', '<5']);
  assert.deepStrictEqual([r.both_present, r.usable, r.ordered, r.unusable_share], [null, null, null, null]);
  const own = applyOrderCellRule(mk({ a_then_b: 12, b_then_a: 0, same_day: 4, neither: 8, no_time: 0, kind_mismatch: 0, too_coarse: 0 }), { min_exposed: 20 }, { mask: false });
  assert.deepStrictEqual([own.table.b_then_a, own.both_present, own.usable, own.ordered, own.unusable_share], [0, 24, 24, 12, 0]);
});

test('C5c: too few usable patients gives insufficient_data; both reasons can show together', () => {
  const r = applyOrderCellRule(mk({ a_then_b: 6, b_then_a: 5, same_day: 3, neither: 4 }), OP);   // usable 18 < 20
  assert.deepStrictEqual([r.ok, r.status, r.reasons], [false, 'insufficient_data', ['too_few_usable']]);
  assert.deepStrictEqual(applyOrderCellRule(mk({ a_then_b: 2, b_then_a: 1, same_day: 3, neither: 4 }), OP).reasons, ['too_few_usable', 'small_key_cell']);
  assert.strictEqual(applyOrderCellRule(mk({ a_then_b: 6, b_then_a: 5, same_day: 3, neither: 6 }), OP).ok, true);   // usable exactly 20
});

test('C5c: the minimum cell is never under 5; a higher one still blocks the statistics but only counts under 5 are hidden', () => {
  const lowered = applyOrderCellRule(mk({ a_then_b: 3, b_then_a: 1, same_day: 20, neither: 20 }), { min_exposed: 20, min_cell: 1 });
  assert.deepStrictEqual([lowered.min_cell, lowered.ok], [MIN_CELL, false]);
  const raised = applyOrderCellRule(mk({ a_then_b: 6, b_then_a: 1, same_day: 20, neither: 20 }), { min_exposed: 20, min_cell: 10 });
  assert.deepStrictEqual([raised.min_cell, raised.ok, raised.reasons, raised.table.a_then_b, raised.table.b_then_a], [10, false, ['small_key_cell'], 6, '<5']);
  assert.strictEqual(applyOrderCellRule(mk(), { min_exposed: 20 }).min_cell, MIN_CELL);
});

test('C5c: the unusable share is no_time + kind_mismatch + too_coarse over patients with both; none when nobody has both', () => {
  const r = applyOrderCellRule(mk({ no_time: 30, kind_mismatch: 5, too_coarse: 5, a_then_b: 30, b_then_a: 10, same_day: 5, neither: 5 }), { min_exposed: 20 });
  assert.deepStrictEqual([r.both_present, r.unusable_share], [90, 40 / 90]);
  const none = applyOrderCellRule(mk({ a_then_b: 0, b_then_a: 0, same_day: 0, neither: 0, no_time: 0, kind_mismatch: 0, too_coarse: 0 }), { min_exposed: 20 }, { mask: false });
  assert.deepStrictEqual([none.ok, none.reasons, none.unusable_share], [false, ['too_few_usable', 'small_key_cell'], null]);
});

test('C5c: with mask on, no hidden count can be worked out from what is returned', () => {
  const r = applyOrderCellRule(mk({ no_time: 2, a_then_b: 30, b_then_a: 10 }), OP);   // no_time 2 is hidden
  assert.strictEqual(r.table.no_time, '<5');
  for (const k of ['both_present', 'usable', 'ordered', 'unusable_share']) assert.strictEqual(r[k], null, k);
  const shown = CLASSES.filter((k) => Number.isInteger(r.table[k]));
  assert.ok(shown.length < CLASSES.length && r.n === 200);   // n is the batch size, not a sum of the classes
});

test('C5c: bad counts or parameters are refused, and the input is not changed', () => {
  for (const [c, p] of [[null, OP], [mk({ a_then_b: 99 }, 1) && { ...mk(), a_then_b: 99 }, OP], [mk(), {}], [mk(), { min_exposed: 0 }], [mk(), { min_exposed: '20' }], [mk(), { min_exposed: 20, min_cell: 0 }], [mk(), { min_exposed: 20, min_cell: 2.5 }], [mk(), undefined]])
    assert.throws(() => applyOrderCellRule(c, p), (e) => e.code === 'invalid');
  const c = mk(), copy = JSON.stringify(c); applyOrderCellRule(c, OP); assert.strictEqual(JSON.stringify(c), copy);
});

test('C5c: works on seqCounts output end to end (fake pool)', async () => {
  const db = { query: async () => ({ rows: [mk({ a_then_b: 12, b_then_a: 0, same_day: 6, neither: 6 })] }) };
  const r = applyOrderCellRule(await seqCounts(db, 'demo', PAIR, RUN), { min_exposed: 20 });
  assert.deepStrictEqual([r.ok, r.table.b_then_a, r.cells.a_then_b], [true, '<5', 12]);
});

// ---- C6: direction statistics and status ----
const rdy = (ab, ba, same_day = 0, neither = 0) => ({ ok: true, cells: { a_then_b: ab, b_then_a: ba, same_day, neither } });
const near = (x, y, e = 1e-12) => assert.ok(Math.abs(x - y) <= e, `${x} vs ${y}`);

test('C6: direction share, ratio and exact sign test, checked by hand (9 against 1 gives 2 * 11 / 1024)', () => {
  const s = seqStats(rdy(9, 1));
  assert.deepStrictEqual([s.ordered, s.direction_share, s.ratio, s.direction, s.p_method], [10, 0.9, 9, 'a_first', 'sign_test_exact']);
  near(s.p, 22 / 1024);
  near(seqStats(rdy(12, 0)).p, 2 / 4096);
  near(seqStats(rdy(5, 5)).p, 1); assert.strictEqual(seqStats(rdy(5, 5)).direction, 'balanced');
  const rev = seqStats(rdy(1, 9)); assert.deepStrictEqual([rev.direction, rev.direction_share], ['b_first', 0.1]); near(rev.p, 22 / 1024);
});

test('C6: a ratio against a direction that never happens is null, not infinity; the share still says it all', () => {
  const s = seqStats(rdy(12, 0));
  assert.deepStrictEqual([s.ratio, s.direction_share, s.direction], [null, 1, 'a_first']);
});

test('C6: same-day ties and neither are reported but never change the test (day precision, PD-12)', () => {
  const base = seqStats(rdy(9, 1)), ties = seqStats(rdy(9, 1, 40, 25));
  assert.deepStrictEqual([ties.p, ties.direction_share, ties.ratio, ties.ordered], [base.p, base.direction_share, base.ratio, base.ordered]);
  assert.deepStrictEqual([ties.ties_left_out, ties.cells.neither], [40, 25]);
  assert.strictEqual(seqStats(rdy(5, 5, 1000)).p, 1);   // a thousand ties do not make an order
});

test('C6: day-precision ties built with classifyOrder: instants hours apart on one day are ties, the next day is an order', () => {
  const x = (t) => ({ t, kind: 'effective', precision: 'instant' });
  const pairs = [['2018-05-01T01:00:00.000Z', '2018-05-01T23:00:00.000Z'], ['2018-05-01T23:00:00.000Z', '2018-05-01T01:00:00.000Z'], ['2018-05-01T23:59:00.000Z', '2018-05-02T00:01:00.000Z']];
  const t = tallyOrder(pairs.map(([a, b]) => classifyOrder(x(a), x(b), { window_days: 7 })));
  assert.deepStrictEqual([t.same_day, t.a_then_b, t.b_then_a], [2, 1, 0]);
});

test('C6: a pair that did not pass the small-cell rule, or has nothing ordered, is refused', () => {
  const low = applyOrderCellRule(mk({ a_then_b: 3, b_then_a: 1, same_day: 20, neither: 20 }), OP);
  for (const x of [low, null, { ok: true }, { ok: false, cells: { a_then_b: 9, b_then_a: 1, same_day: 0, neither: 0 } }, rdy(0, 0, 9, 9), { ok: true, cells: { a_then_b: 1.5, b_then_a: 1, same_day: 0, neither: 0 } }])
    assert.throws(() => seqStats(x), (e) => e.code === 'invalid');
});

const SP = { q_max: 0.05, direction_min: 0.7 };
const item = (q, share, name = 'x') => ({ pair: name, rule: { ok: true, reasons: [] }, stats: { direction_share: share, p: q }, q });

test('C6: status from the run parameters only: both checks pass supported, one weak, none unsupported; either direction counts', () => {
  assert.deepStrictEqual(seqStatus(item(0.01, 0.9), SP), { status: 'supported', q_ok: true, direction_ok: true, reasons: [] });
  assert.strictEqual(seqStatus(item(0.01, 0.1), SP).status, 'supported');                 // B mostly first
  assert.strictEqual(seqStatus(item(0.01, 0.7), SP).status, 'supported');                 // exactly direction_min
  assert.strictEqual(seqStatus(item(0.01, 0.65), SP).status, 'weak');
  assert.deepStrictEqual(seqStatus(item(0.2, 0.95), SP).reasons, ['q_not_below_max']);
  assert.strictEqual(seqStatus(item(0.2, 0.95), SP).status, 'weak');
  assert.deepStrictEqual(seqStatus(item(0.2, 0.55), SP), { status: 'unsupported', q_ok: false, direction_ok: false, reasons: ['q_not_below_max', 'direction_below_min'] });
  assert.strictEqual(seqStatus(item(0.05, 0.9), SP).q_ok, false);                          // q equal to q_max is not below it
  assert.strictEqual(seqStatus(item(0.03, 0.9), { ...SP, q_max: 0.01 }).status, 'weak');   // the parameters decide
  assert.strictEqual(seqStatus(item(0.03, 0.9), { ...SP, direction_min: 0.95 }).status, 'weak');
});

test('C6: a pair that failed the small-cell rule is insufficient_data with its reasons', () => {
  const low = applyOrderCellRule(mk({ a_then_b: 3, b_then_a: 1, same_day: 20, neither: 20 }), OP);
  assert.deepStrictEqual(seqStatus({ pair: 'x', rule: low, stats: null, q: null }, SP), { status: 'insufficient_data', q_ok: null, direction_ok: null, reasons: ['small_key_cell'] });
});

test('C6: bad parameters or items are refused, not guessed', () => {
  for (const p of [undefined, {}, { q_max: 0, direction_min: 0.7 }, { q_max: 2, direction_min: 0.7 }, { q_max: 0.05, direction_min: 0.5 }, { q_max: 0.05, direction_min: 1.1 }, { q_max: 0.05 }, { q_max: '0.05', direction_min: 0.7 }])
    assert.throws(() => seqStatus(item(0.01, 0.9), p), (e) => e.code === 'invalid');
  for (const x of [null, {}, item(null, 0.9), item(1.5, 0.9), item(0.01, 1.2), item(0.01, undefined), { pair: 'a', rule: { ok: true, reasons: [] }, stats: null }, { pair: 'a', rule: { ok: false, reasons: [] }, stats: { direction_share: 0.9 }, q: 0.01 }])
    assert.throws(() => seqStatus(x, SP), (e) => e.code === 'invalid');
});

test('C6 planted: obesity before HTN (12 against 0), HTN before CKD (8 against 0), the reverse reads as B first; q over the run and status', () => {
  const dir = path.join(__dirname, 'fixtures', 'planted');
  const X = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8')).entry.map((e) => e.resource).filter((r) => r.resourceType === 'Condition');
  const first = (code) => {
    const m = new Map();
    for (const r of res.filter((x) => x.code.coding[0].code === code)) {
      const pt = r.subject.reference.replace('Patient/', ''), t = r.onsetDateTime || null;
      m.set(pt, t === null ? { t: null, kind: 'onset', precision: null } : { t, kind: 'onset', precision: t.length === 10 ? 'day' : 'instant' });
    }
    return m;
  };
  const counts = (ca, cb) => {
    const A = first(ca), B = first(cb), t = tallyOrder([...A.keys()].filter((k) => B.has(k)).map((k) => classifyOrder(A.get(k), B.get(k), { window_days: 3650 })));
    return { n: X.patients, both_present: t.n, ...Object.fromEntries(CLASSES.map((k) => [k, t[k]])) };
  };
  const ob = X.codes.obesity.code, ht = X.codes.htn.code, ck = X.codes.ckd.code;
  const P = { min_exposed: 8 };
  const items = [['obesity->htn', ob, ht], ['htn->ckd', ht, ck], ['ckd->htn', ck, ht]].map(([name, a, b]) => {
    const rule = applyOrderCellRule(counts(a, b), P);
    return { pair: name, rule, stats: rule.ok ? seqStats(rule) : null };
  });
  assert.deepStrictEqual(items.map((i) => i.rule.ok), [true, true, true]);
  const [o, h, r] = items.map((i) => i.stats);
  assert.deepStrictEqual([o.cells.a_then_b, o.cells.b_then_a, h.cells.a_then_b, h.cells.b_then_a, r.cells.a_then_b, r.cells.b_then_a], [12, 0, 8, 0, 0, 8]);
  near(o.p, 2 / 4096); near(h.p, 2 / 256); near(r.p, 2 / 256);
  assert.deepStrictEqual([o.direction, h.direction, r.direction], ['a_first', 'a_first', 'b_first']);
  assert.strictEqual(o.cells.a_then_b, X.order_obesity_before_htn.obesity_first);
  const adj = adjustRun(items);
  assert.strictEqual(adj.tests, 3);
  const SPN = { q_max: 0.05, direction_min: 0.8 };
  const st = adj.items.map((i) => seqStatus(i, SPN).status);
  assert.deepStrictEqual(st, ['supported', 'supported', 'supported']);
  assert.ok(adj.items.every((i) => i.q >= i.stats.p && i.q <= 1));
  // the same planted pairs with the usual 20 exposed: too few usable patients, so insufficient_data and no statistics
  const low = applyOrderCellRule(counts(ob, ht), { min_exposed: 20 });
  assert.deepStrictEqual([low.ok, low.status, low.reasons, low.cells], [false, 'insufficient_data', ['too_few_usable'], null]);
  assert.ok(!/caus/i.test(JSON.stringify(st)));
});

test('C6: end to end with counts from the SQL shape: stats p equals the stats.js sign test of the two directions', () => {
  const rule = applyOrderCellRule(mk({ a_then_b: 30, b_then_a: 10 }), OP), s = seqStats(rule);
  assert.strictEqual(s.p, Math.min(1, signTest(30, 10)));
  assert.ok(s.p < 0.01 && s.direction === 'a_first');
});

// Row O1: windows and follow-up outcomes
const { windowOf, followOutcome, tallyOutcomes, outcomeTable, OUTCOMES } = require('../miner-seq');
const ev = (t, extra = {}) => ({ t, t_precision: 'day', ...extra });
const A = ev('2018-01-01');
const out = (b, w = 'd30', last = ev('2018-12-31'), a = A) => followOutcome(a, b, w, last);

test('O1: windows are the names of cascade-time or a custom number of days; anything else is refused', () => {
  assert.deepStrictEqual([windowOf('d7'), windowOf('same_day'), windowOf('lifetime'), windowOf('same_encounter'), windowOf(14)], [7, 0, Infinity, 'encounter', 14]);
  for (const bad of ['d8', -1, 1.5, null, undefined]) assert.throws(() => windowOf(bad), (e) => e.code === 'invalid' && /unknown window/.test(e.message));
  assert.throws(() => followOutcome(A, [], 'weekly'), /unknown window/);
});

test('O1: the six outcomes of one patient with A, each reached on its own', () => {
  assert.strictEqual(out([ev('2018-01-20')]), 'b_after_in_window');
  assert.strictEqual(out([ev('2018-01-31')]), 'b_after_in_window');                       // exactly the window
  assert.strictEqual(out([ev('2018-03-01')]), 'no_b_follow_up_ok');                        // a B beyond the window is no B in the window
  assert.strictEqual(out([], 'd30', ev('2018-01-15')), 'insufficient_follow_up');         // not seen for long enough: not "no B"
  assert.strictEqual(out([ev('2017-12-01')]), 'b_before_a');
  assert.strictEqual(out([ev('2018-01-01')]), 'same_time');
  assert.strictEqual(out([ev('2018-01-20')], 'd30', null, { t: null }), 'unknown');       // A has no usable time
  assert.strictEqual(followOutcome(null, [ev('2018-01-20')], 'd30', null), 'unknown');
  assert.strictEqual(out([{ t: null }]), 'unknown');                                       // B present but undated: nothing is decided
  assert.strictEqual(out([], 'lifetime', null), 'no_b_follow_up_ok');
  assert.strictEqual(out([ev('2018-01-12')], 14), 'b_after_in_window');
  assert.strictEqual(out([ev('2018-01-20', { encounter_id: 'e1' })], 'same_encounter', null, ev('2018-01-01', { encounter_id: 'e1' })), 'b_after_in_window');
  assert.strictEqual(out([ev('2018-01-20', { encounter_id: 'e2' })], 'same_encounter', null, ev('2018-01-01', { encounter_id: 'e1' })), 'no_b_follow_up_ok');
});

test('O1: tallyOutcomes keeps all six apart and refuses an unknown word', () => {
  const t = tallyOutcomes(['b_after_in_window', 'b_after_in_window', 'unknown', 'insufficient_follow_up']);
  assert.deepStrictEqual([t.b_after_in_window, t.unknown, t.insufficient_follow_up, t.no_b_follow_up_ok, t.n], [2, 1, 1, 0, 4]);
  assert.deepStrictEqual(OUTCOMES.length, 6);
  assert.throws(() => tallyOutcomes(['b_after_in_window', 'late']), /outcomes\[1\]/);
});

test('O1: outcomeTable shows crude shares only when no cell is hidden; under 5 is <5, never 0; insufficient follow-up stays out of the share', () => {
  const base = { b_after_in_window: 30, b_before_a: 10, same_time: 6, no_b_follow_up_ok: 20, insufficient_follow_up: 14, unknown: 20 };
  const c = { ...base, n: 100 }, r = outcomeTable(c);
  assert.deepStrictEqual([r.with_follow_up, r.share_b_after, r.insufficient_follow_up_share, r.table.same_time], [50, 0.6, 0.14, 6]);
  const h = outcomeTable({ ...base, same_time: 3, n: 97 });
  assert.deepStrictEqual([h.table.same_time, h.table.unknown, h.with_follow_up, h.share_b_after, h.insufficient_follow_up_share, h.n], ['<5', 20, null, null, null, 97]);
  assert.strictEqual(outcomeTable({ ...base, same_time: 0, n: 94 }).table.same_time, '<5');
  const raw = outcomeTable({ ...base, same_time: 3, n: 97 }, { mask: false });
  assert.deepStrictEqual([raw.table.same_time, raw.with_follow_up], [3, 50]);
  assert.strictEqual(outcomeTable({ ...base, b_after_in_window: 0, no_b_follow_up_ok: 0, n: 50 }, { mask: false }).share_b_after, null);   // nobody with enough follow-up: no share
  assert.throws(() => outcomeTable({ ...base, n: 99 }), /add up/);
  assert.throws(() => outcomeTable({ ...base, unknown: -1, n: 79 }), /unknown/);
});
