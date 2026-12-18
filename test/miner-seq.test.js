// Rows C5a, C5b and C5c tests: the order classifier and the tally (pure), the planted fixture's obesity then HTN order, the count SQL (fake pool; PostgreSQL part needs SMOKE_DATABASE_URL) and the small-cell rule on the ordered counts.
// Run: node --test test/miner-seq.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { classifyOrder, tallyOrder, dayNumber, seqCountsQuery, seqCountsOf, seqCounts, applyOrderCellRule, CLASSES } = require('../miner-seq');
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
