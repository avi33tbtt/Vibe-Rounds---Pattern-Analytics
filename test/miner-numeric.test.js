// Row O6 tests: numeric change relationships (Pearson, Spearman on within-patient changes, units checked, small-cell rule). Pure, no database.
// Run: node --test test/miner-numeric.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { numericChanges, pearson, spearman, relation, applyNumericCellRule, ranks } = require('../miner-numeric');

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const side = (a, b, ua = 'mg/dL', ub = ua) => ({ pre: a === null ? null : { value: a, unit: ua }, post: b === null ? null : { value: b, unit: ub } });
const U = { unit_a: 'mg/dL', unit_b: '%' };
const pat = (a, b) => ({ a: a && side(a[0], a[1], 'mg/dL'), b: b && side(b[0], b[1], '%') });
const X = [1, 3, 2, 6, 5, 9, 8, 12, 11, 10], Y = [2, 1, 4, 3, 7, 6, 9, 8, 12, 15];

test('Pearson and Spearman agree with the reference values (scipy), p and the Fisher interval', () => {
  let r = pearson([1, 2, 3, 4, 5], [2, 4, 5, 4, 5]); near(r.r, 0.7745966692414835); near(r.p, 0.1240270626575546); assert.strictEqual(r.ci95.length, 2);
  r = pearson(X, Y); near(r.r, 0.7734962706625857); near(r.p, 0.008671306342107585); near(r.ci95[0], 0.2804557176278045, 1e-4); near(r.ci95[1], 0.9435842251356226, 1e-4);
  r = spearman([1, 2, 3, 4, 5], [2, 4, 5, 4, 5]); near(r.r, 0.7378647873726218); near(r.p, 0.15461852312844926, 1e-9);   // t approximation, tied ranks
  r = spearman(X, Y); near(r.r, 0.7696969696969697); near(r.p, 0.009221952722215994, 1e-9); assert.strictEqual(r.p_method, 't_test_approx');
});
test('ranks give ties the average rank; perfect order gives r of 1 or -1 and p of 0; too few or constant series give null with a reason', () => {
  assert.deepStrictEqual(ranks([10, 20, 20, 5]), [2, 3.5, 3.5, 1]);
  assert.deepStrictEqual([spearman([1, 2, 3, 4], [10, 20, 30, 40]).r, spearman([1, 2, 3, 4], [10, 20, 30, 40]).p, pearson([1, 2, 3], [3, 2, 1]).r], [1, 0, -1]);
  assert.deepStrictEqual([pearson([1, 2], [1, 2]).reason, pearson([1, 2], [1, 2]).r, pearson([4, 4, 4], [1, 2, 3]).reason, spearman([1, 2, 3], [5, 5, 5]).p], ['too_few', null, 'constant', null]);
  assert.throws(() => pearson([1, 2, 3], [1, 2]), /same length/); assert.throws(() => pearson([1, 'a', 3], [1, 2, 3]), /finite numbers/);
});
test('numericChanges: pairs need both changes; the rest are counted, never dropped; change is post minus pre rounded', () => {
  const c = numericChanges([pat([8, 7], [7, 6.5]), pat([9, 9.1], [8, 8]), pat([5, 6], null), pat(null, [3, 4]), pat([1, null], [2, 3]), { a: null, b: null }, pat([0.1, 0.3], [1, 1.5])], U);
  assert.deepStrictEqual([c.n_patients, c.n_pairs, c.only_a, c.only_b, c.neither], [7, 3, 1, 2, 1]);
  assert.strictEqual(c.n_pairs + c.only_a + c.only_b + c.neither, c.n_patients);
  assert.deepStrictEqual([c.x, c.y], [[-1, 0.1, 0.2], [-0.5, 0, 0.5]]);
});
test('units are checked, never converted: another unit, a missing unit param or a bad shape is refused', () => {
  assert.throws(() => numericChanges([{ a: side(1, 2, 'mg/dL', 'mmol/L'), b: null }], U), /never converted/);
  assert.throws(() => numericChanges([{ a: null, b: side(1, 2, 'mg/dL') }], U), /patients\[0\]\.b\.pre\.unit must be %/);
  assert.throws(() => numericChanges([], { unit_a: 'mg/dL' }), /unit_a and params\.unit_b/);
  assert.throws(() => numericChanges({}, U), /must be a list/); assert.throws(() => numericChanges([null], U), /must be \{ a, b \}/);
  assert.throws(() => numericChanges([{ a: { pre: { value: NaN, unit: 'mg/dL' }, post: null }, b: null }], U), /finite number/);
});
test('relation: counts and both correlations of the changes, with no per-patient data in the answer', () => {
  const pats = X.map((x, i) => pat([0, x], [0, Y[i]])).concat([pat([1, 2], null), { a: null, b: null }]);
  const r = relation(pats, U);
  assert.deepStrictEqual([r.n_patients, r.n_pairs, r.only_a, r.only_b, r.neither, r.unit_a, r.unit_b], [12, 10, 1, 0, 1, 'mg/dL', '%']);
  near(r.pearson.r, 0.7734962706625857); near(r.spearman.r, 0.7696969696969697); assert.ok(!('x' in r) && !('y' in r));
});
test('cell rule: ok with the statistics; too few pairs and constant change are insufficient_data with null statistics; min_pairs is never under 5', () => {
  const pats = X.map((x, i) => pat([0, x], [0, Y[i]])).concat([pat([1, 2], null), pat([1, 2], null), pat([1, 2], null), pat([1, 2], null), pat([1, 2], null), pat(null, [1, 2]), pat(null, [1, 2]), pat(null, [1, 2]), pat(null, [1, 2]), pat(null, [1, 2]), { a: null, b: null }, { a: null, b: null }, { a: null, b: null }, { a: null, b: null }, { a: null, b: null }]);
  const r = relation(pats, U), ok = applyNumericCellRule(r, { min_pairs: 1 });
  assert.deepStrictEqual([ok.ok, ok.status, ok.min_pairs, ok.cells, ok.n_patients, ok.table], [true, null, 5, { n_pairs: 10 }, 25, { n_pairs: 10, only_a: 5, only_b: 5, neither: 5 }]);
  near(ok.pearson.r, 0.7734962706625857); assert.deepStrictEqual(Object.keys(ok.spearman), ['n', 'r', 'p', 'ci95', 'p_method']);
  const few = applyNumericCellRule(relation(pats.slice(0, 4), U), { min_pairs: 1 }, { mask: false });
  assert.deepStrictEqual([few.ok, few.status, few.reasons, few.pearson, few.spearman, few.cells, few.table.n_pairs], [false, 'insufficient_data', ['too_few_pairs'], null, null, null, 4]);
  assert.strictEqual(applyNumericCellRule(r, { min_pairs: 11 }).reasons[0], 'too_few_pairs');
  const flat = applyNumericCellRule(relation(Array.from({ length: 6 }, (_, i) => pat([0, 1], [0, i])), U), { min_pairs: 5 });
  assert.deepStrictEqual([flat.status, flat.reasons, flat.pearson], ['insufficient_data', ['constant_change'], null]);
  assert.throws(() => applyNumericCellRule(r, { min_pairs: 0 }), /min_pairs/); assert.throws(() => applyNumericCellRule({ ...r, n_pairs: 9 }, { min_pairs: 1 }), /do not add up/);
});
test('mask: a count under 5 shows as <5 (a 0 too); one hidden count hides n_patients and every statistic; the owner view (mask false) shows them', () => {
  const pats = X.map((x, i) => pat([0, x], [0, Y[i]])).concat([pat([1, 2], null), pat([1, 2], null), pat([1, 2], null)]);
  const r = relation(pats, U), m = applyNumericCellRule(r, { min_pairs: 5 }), o = applyNumericCellRule(r, { min_pairs: 5 }, { mask: false });
  assert.deepStrictEqual([m.table.only_a, m.table.only_b, m.table.neither, m.n_patients, m.pearson, m.spearman, m.ok], ['<5', '<5', '<5', null, null, null, true]);
  assert.deepStrictEqual([o.table.only_a, o.table.only_b, o.n_patients], [3, 0, 13]); near(o.pearson.r, 0.7734962706625857);
  assert.ok(!JSON.stringify(m).includes('"only_b":0'));
});

// ---- Row O6c: numericQuery, numericSummaryOf, numeric ----
const { numericQuery, numericSummaryOf, numeric } = require('../miner-numeric');
const { patientWindows } = require('../miner-temporal');
const AN = { system: 'http://x.org/s', code: 'dm2' }, LA = { system: 'http://x.org/l', code: 'hba1c' }, LB = { system: 'http://x.org/l', code: 'weight' };
const NP = { window_days: 90, unit_a: '%', unit_b: 'kg' };
const ROW = { n_patients: 30, n_pairs: 10, only_a: 5, only_b: 5, neither: 10, pearson_r: 0.7734962706625857, spearman_r: 0.7696969696969697 };

test('O6c: numericQuery is one parameterised SELECT; names are placeholders, nothing from the caller is in the text but the batch suffix', () => {
  const q = numericQuery('demo_1', { system: 'http://x.org/s', code: "a'; DROP TABLE y;--" }, LA, LB, { ...NP, allow_kind_pairs: [['onset', 'effective']] });
  assert.match(q.text, /^WITH /); assert.ok(!/DROP|INSERT|UPDATE|DELETE/i.test(q.text)); assert.ok(!q.text.includes('DROP TABLE'));
  assert.ok(q.text.includes('cce_demo_1')); 
  assert.deepStrictEqual(q.values, [AN.system, "a'; DROP TABLE y;--", LA.system, LA.code, '%', LB.system, LB.code, 'kg', 90, ['onset'], ['effective']]);
  assert.deepStrictEqual(numericQuery('demo', AN, LA, LB, NP).values.slice(8), [90, [], []]);   // no cross-kind pair unless the run lists one
  const asked = [...q.text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
  assert.deepStrictEqual([Math.min(...asked), Math.max(...asked)], [1, 11]); assert.ok([...new Set(asked)].length === 11, 'every parameter is used');
  assert.match(q.text, /AS n_patients/); assert.ok(!/SELECT[^()]*\bpatient\b[^()]*FROM pr\b/.test(q.text));   // the answer holds aggregates only
});
test('O6c: numericQuery refuses a bad batch, element, window or missing unit', () => {
  assert.throws(() => numericQuery('x; drop', AN, LA, LB, NP), /Invalid batch/);
  assert.throws(() => numericQuery('demo', { system: 'a' }, LA, LB, NP), /anchor needs/); assert.throws(() => numericQuery('demo', AN, LA, { ...LB, value_rule: {} }, NP), /labB: value rules/);
  assert.throws(() => numericQuery('demo', AN, LA, LB, { ...NP, window_days: 0 }), /window_days/); assert.throws(() => numericQuery('demo', AN, LA, LB, { window_days: 9, unit_a: '%' }), /unit_a and params\.unit_b/);
});
test('O6c: numericSummaryOf gives the relation shape with p and the interval from r and n; a null r is constant or too_few; bad rows are refused', () => {
  const r = numericSummaryOf({ ...ROW, n_pairs: 10, n_patients: 30 }, NP);
  assert.deepStrictEqual([r.n_patients, r.n_pairs, r.only_a, r.only_b, r.neither, r.unit_a, r.unit_b], [30, 10, 5, 5, 10, '%', 'kg']);
  near(r.pearson.p, 0.008671306342107585); near(r.spearman.p, 0.009221952722215994, 1e-9); near(r.pearson.ci95[0], 0.2804557176278045, 1e-4);
  assert.deepStrictEqual(applyNumericCellRule(r, { min_pairs: 5 }, { mask: false }).status, null);
  assert.deepStrictEqual([numericSummaryOf({ ...ROW, pearson_r: null }, NP).pearson.reason, numericSummaryOf({ ...ROW, n_pairs: 2, n_patients: 22, pearson_r: null, spearman_r: null }, NP).spearman.reason], ['constant', 'too_few']);
  assert.strictEqual(numericSummaryOf({ ...ROW, pearson_r: '0.5' }, NP).pearson.r, 0.5);   // pg may give numbers as text
  assert.throws(() => numericSummaryOf({ ...ROW, n_patients: 31 }, NP), /do not add up/); assert.throws(() => numericSummaryOf({ ...ROW, pearson_r: 1.5 }, NP), /from -1 to 1/);
  assert.throws(() => numericSummaryOf({ ...ROW, n_pairs: 2, n_patients: 22 }, NP), /fewer than 3 pairs/); assert.throws(() => numericSummaryOf({ ...ROW, only_a: 1.5 }, NP), /whole number/);
  assert.throws(() => numericSummaryOf(null, NP), /no row/);
  assert.ok(!/patient|id/.test(Object.keys(r).join(' ').replace(/n_patients/, '')));
});
test('O6c: numeric runs the query on the pool it is given and checks the row', async () => {
  const seen = [];
  const r = await numeric({ query: async (text, values) => { seen.push({ text, values }); return { rows: [ROW] }; } }, 'demo', AN, LA, LB, NP);
  assert.deepStrictEqual([seen.length, seen[0].values.length, r.n_pairs], [1, 11, 10]);
  await assert.rejects(numeric({ query: async () => ({ rows: [] }) }, 'demo', AN, LA, LB, NP), /no row/);
});

// PostgreSQL part: the SQL must give what the pure code gives on the same data. Needs SMOKE_DATABASE_URL (a throwaway database).
const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP miner-numeric pg: SMOKE_DATABASE_URL is not set, the SQL was not run on PostgreSQL.');
test('O6c on PostgreSQL: numeric() equals relation() built from patientWindows on the same synthetic rows', { skip: !url }, async () => {
  const { Pool } = require('pg'), pool = new Pool({ connectionString: url });
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const rows = [], day = (n) => new Date(Date.UTC(2020, 0, 1) + n * 864e5).toISOString().slice(0, 10), expected = [];
  const mk = (patient, system, code, t, value, unit, kind = 'onset', precision = 'day') => rows.push({ patient, system, code, t, t_kind: kind, t_precision: precision, value_num: value, unit });
  for (let i = 0; i < 60; i++) {
    const p = `p${i}`, a0 = Math.floor(rnd() * 200);
    if (i % 12 === 11) { mk(p, AN.system, 'other', day(a0), null, null); continue; }   // no anchor
    mk(p, AN.system, AN.code, day(a0 + 40), null, null); mk(p, AN.system, AN.code, day(a0), null, null);   // the first dated anchor row is a0
    const A = [], B = [];
    const put = (list, lab, unit) => { for (const off of [-30, -10, -3, 5, 20, 100]) if (rnd() < 0.6) { const v = Math.round(rnd() * 10 * 10) / 10 + (off > 0 ? i / 10 : 0); const t = day(a0 + off); const same = rnd() < 0.1 ? 'effective' : 'onset'; mk(p, lab.system, lab.code, t, v, rnd() < 0.05 ? 'bad' : unit, same); list.push({ t, kind: same, precision: 'day', value: v, unit: rows[rows.length - 1].unit }); } };
    put(A, LA, '%'); put(B, LB, 'kg');
    const an = { t: day(a0), kind: 'onset', precision: 'day' }, w = (l, u) => patientWindows(an, l, { window_days: 90, unit: u });
    const wa = w(A, '%'), wb = w(B, 'kg'), side = (s) => (s ? { value: s.value, unit: s.unit } : null);
    expected.push({ a: wa.pre && wa.post ? { pre: side(wa.pre), post: side(wa.post) } : null, b: wb.pre && wb.post ? { pre: side(wb.pre), post: side(wb.post) } : null });
  }
  const T = 'numtest_' + process.pid;
  try {
    await pool.query(`DROP TABLE IF EXISTS cce_${T}; CREATE TABLE cce_${T} (patient text, system text, code text, t text, t_kind text, t_precision text, value_num numeric, unit text)`);
    for (const r of rows) await pool.query(`INSERT INTO cce_${T} VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [r.patient, r.system, r.code, r.t, r.t_kind, r.t_precision, r.value_num, r.unit]);
    const got = await numeric(pool, T, AN, LA, LB, NP), want = relation(expected.map((e) => ({ a: e.a, b: e.b })), NP);
    // patients with an anchor row of another code are in n_patients but have no changes: expected holds only the anchored ones, so add them as neither
    const missing = got.n_patients - want.n_patients; want.neither += missing; want.n_patients += missing;
    assert.deepStrictEqual([got.n_patients, got.n_pairs, got.only_a, got.only_b, got.neither], [want.n_patients, want.n_pairs, want.only_a, want.only_b, want.neither]);
    assert.ok(got.n_pairs >= 10, 'the data gives enough pairs to compare');
    near(got.pearson.r, want.pearson.r, 1e-9); near(got.spearman.r, want.spearman.r, 1e-9);
  } finally { await pool.query(`DROP TABLE IF EXISTS cce_${T}`); await pool.end(); }
});
