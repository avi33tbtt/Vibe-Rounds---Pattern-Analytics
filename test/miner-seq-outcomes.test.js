// Row O1b tests: outcomeCountsQuery / outcomeCountsOf / outcomeCounts (miner-seq.js). Fake pool for the shape and the refusals; the PostgreSQL part needs SMOKE_DATABASE_URL and compares the SQL with followOutcome patient by patient.
// Run: node --test test/miner-seq-outcomes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { outcomeCountsQuery, outcomeCountsOf, outcomeCounts, outcomeTable, followOutcome, tallyOutcomes, OUTCOMES } = require('../miner-seq');
const { compare } = require('../cce-time');

const A = { system: 'S', code: 'a' }, B = { system: 'T', code: 'b' };
const Q = (window, pair = { a: A, b: B }, batch = 'o1btest') => outcomeCountsQuery(batch, pair, { window });
const row = (o = {}) => { const r = { n: 100, b_after_in_window: 20, b_before_a: 5, same_time: 3, no_b_follow_up_ok: 30, insufficient_follow_up: 8, unknown: 4, ...o }; r.with_a = OUTCOMES.reduce((s, k) => s + r[k], 0); return r; };

test('O1b query: parameterised, SELECT only, values in order, window mode and days travel as values', () => {
  const q = Q('d30');
  assert.deepStrictEqual(q.values, ['S', 'a', 'T', 'b', 'days', 30]);
  assert.ok(/^WITH /.test(q.text) && !/\b(INSERT|UPDATE|DELETE|DROP|ALTER)\b/i.test(q.text));
  assert.ok(q.text.includes('cce_o1btest') && !q.text.includes("'S'") && !q.text.includes("'a'"));
  for (const k of OUTCOMES) assert.ok(q.text.includes(`AS ${k}`), k);
  assert.deepStrictEqual(Q('lifetime').values.slice(4), ['lifetime', null]);
  assert.deepStrictEqual(Q('same_encounter').values.slice(4), ['encounter', null]);
  assert.deepStrictEqual(Q('same_day').values.slice(4), ['days', 0]);
  assert.deepStrictEqual(Q(45).values.slice(4), ['days', 45]);
});

test('O1b query: refusals', () => {
  assert.throws(() => Q('d30', { a: A, b: B }, 'bad;name'), /batch/i);
  assert.throws(() => Q('d30', { a: A, b: A }), /different/);
  assert.throws(() => Q('d30', { a: A, b: { system: 'T' } }), /pair\.b/);
  assert.throws(() => Q('d30', { a: { ...A, value_rule: {} }, b: B }), /not supported/);
  assert.throws(() => Q('d30', { a: A, b: B, window: 'd7' }), /pair\.window/);
  assert.throws(() => Q(undefined), /params\.window is required/);
  assert.throws(() => Q('d31'), /unknown window/);
  assert.throws(() => Q(-1), /unknown window/);
  assert.throws(() => outcomeCountsQuery('o1btest', null, { window: 'd7' }), /pair/);
});

test('O1b outcomeCountsOf: checked and shaped for outcomeTable', () => {
  const c = outcomeCountsOf(row());
  assert.deepStrictEqual([c.n, c.batch_n, c.b_after_in_window, c.unknown], [70, 100, 20, 4]);
  const t = outcomeTable(c, { mask: false });
  assert.deepStrictEqual([t.n, t.with_follow_up], [70, 50]);
  assert.deepStrictEqual(outcomeCountsOf({ ...row(), n: '100' }).batch_n, 100);   // pg may hand counts back as text
  assert.throws(() => outcomeCountsOf(undefined), /no row/);
  assert.throws(() => outcomeCountsOf({ ...row(), with_a: 71 }), /add up/);
  assert.throws(() => outcomeCountsOf({ ...row(), n: 10 }), /more patients/);
  assert.throws(() => outcomeCountsOf({ ...row(), unknown: -1, with_a: 65 }), /unknown/);
  assert.throws(() => outcomeCountsOf({ ...row(), same_time: 1.5 }), /same_time/);
});

test('O1b outcomeCountsOf: a small cell is masked by outcomeTable, the totals and shares are left out', () => {
  const t = outcomeTable(outcomeCountsOf(row({ same_time: 2 })));
  assert.strictEqual(t.table.same_time, '<5');
  assert.deepStrictEqual([t.with_follow_up, t.share_b_after], [null, null]);
});

test('O1b outcomeCounts: runs the query on the pool it is given (fake pool)', async () => {
  const seen = [];
  const db = { query: async (text, values) => { seen.push([text, values]); return { rows: [row()] }; } };
  const c = await outcomeCounts(db, 'o1btest', { a: A, b: B }, { window: 'd90' });
  assert.strictEqual(seen.length, 1);
  assert.deepStrictEqual(seen[0][1], ['S', 'a', 'T', 'b', 'days', 90]);
  assert.strictEqual(c.n, 70);
  await assert.rejects(outcomeCounts({ query: async () => ({ rows: [] }) }, 'o1btest', { a: A, b: B }, { window: 'd90' }), /no row/);
});

// PostgreSQL: the same rows go to the SQL and to followOutcome (cascade-time.js); they must agree patient by patient, in every window.
const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP miner-seq-outcomes PG: SMOKE_DATABASE_URL is not set, the outcome count SQL was not checked on PostgreSQL.');
test('O1b on PostgreSQL: the six counts equal followOutcome over every patient with A, in several windows', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  // [patient, element, t, precision, encounter]; element a = A, b = B, z = something else (follow-up only)
  const R = (p, e, t, pr = 'day', enc = null) => [p, e, t, t === null ? null : pr, enc];
  const rows = [
    R('p01', 'a', '2020-03-01'), R('p01', 'b', '2020-03-10'),                                            // b_after_in_window
    R('p02', 'a', '2020-03-01'), R('p02', 'b', '2020-02-01'),                                            // b_before_a
    R('p03', 'a', '2020-03-01'), R('p03', 'b', '2020-03-01'),                                            // same_time
    R('p04', 'a', '2020-03-01'), R('p04', 'z', '2020-05-01'),                                            // no_b_follow_up_ok (30 window)
    R('p05', 'a', '2020-03-01'), R('p05', 'z', '2020-03-15'),                                            // insufficient_follow_up
    R('p06', 'a', null), R('p06', 'b', '2020-03-02'),                                                    // unknown: A has no time
    R('p07', 'a', '2020-03-01'), R('p07', 'b', null),                                                    // unknown: B has no time
    R('p08', 'a', '2020-03-01'), R('p08', 'b', '2020-04-15'),                                            // B beyond the window; follow-up reaches it
    R('p09', 'a', '2020-03', 'month'), R('p09', 'b', '2020-03-10'),                                      // unknown: month vs day overlap
    R('p10', 'a', '2020-03-01'), R('p10', 'b', '2020-03-31'),                                            // day 30: in the window
    R('p11', 'a', '2020-03-01'), R('p11', 'b', '2020-04-01'),                                            // day 31: outside
    R('p12', 'a', '2020-03-01T10:00:00Z', 'instant'), R('p12', 'b', '2020-03-01T12:00:00Z', 'instant'), // same day, B later: in window
    R('p13', 'a', '2021-06-01'), R('p13', 'a', '2020-03-01'), R('p13', 'b', '2020-03-05'),               // first A wins
    R('p14', 'b', '2020-03-01'),                                                                         // only B: not counted
    R('p15', 'z', '2020-03-01'),                                                                         // neither
    R('p16', 'a', '2020-03-01'), R('p16', 'b', '2020-01-01'), R('p16', 'b', '2020-03-05'),               // B before and B in window: in window wins
    R('p17', 'a', '2020-03-01'), R('p17', 'b', null), R('p17', 'b', '2020-05-01'),                       // an undated B: unknown
    R('p18', 'a', '2020-03-01', 'day', 'e1'), R('p18', 'b', '2020-03-09', 'day', 'e1'),                 // same encounter
    R('p19', 'a', '2020-03-01', 'day', 'e1'), R('p19', 'b', '2020-03-09', 'day', 'e2'),                 // other encounter
    R('p20', 'a', '2019', 'year'), R('p20', 'b', '2021-01-01'),                                          // year A, B later than the whole year
    R('p21', 'a', '2020-03-01'), R('p21', 'z', '2021-01', 'month'),                                      // last element at month precision: days cannot be counted
    R('unknown', 'a', '2020-03-01'), R('unknown', 'b', '2020-03-02'), ['', 'a', '2020-03-01', 'day', null], [null, 'b', '2020-03-01', 'day', null]   // not patients
  ];
  const isPt = (p) => p && p !== 'unknown';
  const ev = (r) => ({ t: r[2], t_precision: r[3], encounter_id: r[4] || undefined });
  const dated = (e) => e.t && compare(e, e) !== 'unknown';
  const firstA = (list) => { const d = list.filter(dated).sort((x, y) => (compare(x, y) === 'before' ? -1 : compare(x, y) === 'after' ? 1 : 0)); return d[0] || list[0]; };
  const lastOf = (list) => list.filter(dated).reduce((m, e) => (m === null || compare(m, e) === 'before' ? e : m), null);
  try {
    await pool.query('DROP TABLE IF EXISTS cce_o1btest');
    await pool.query('CREATE TABLE cce_o1btest (patient text, encounter text, system text, code text, t text, t_kind text, t_precision text)');
    for (const [p, e, t, pr, enc] of rows) await pool.query('INSERT INTO cce_o1btest VALUES ($1, $2, $3, $4, $5, $6, $7)', [p, enc, e === 'b' ? 'T' : 'S', e, t, 'onset', pr]);
    const patients = [...new Set(rows.map((r) => r[0]).filter(isPt))];
    const withA = patients.filter((p) => rows.some((r) => r[0] === p && r[1] === 'a'));
    for (const w of ['d30', 'd7', 'same_day', 'lifetime', 'same_encounter', 365]) {
      const got = await outcomeCounts(pool, 'o1btest', { a: A, b: B }, { window: w });
      const per = withA.map((p) => {
        const mine = rows.filter((r) => r[0] === p).map(ev);
        const as = rows.filter((r) => r[0] === p && r[1] === 'a').map(ev), bs = rows.filter((r) => r[0] === p && r[1] === 'b').map(ev);
        return followOutcome(firstA(as), bs, w, lastOf(mine));
      });
      const want = tallyOutcomes(per);
      assert.strictEqual(got.batch_n, patients.length, w);
      for (const k of OUTCOMES) assert.strictEqual(got[k], want[k], `${w}: ${k}`);
      assert.strictEqual(got.n, want.n, w);
      if (w === 'd30') assert.deepStrictEqual(OUTCOMES.map((k) => got[k]), [7, 1, 1, 3, 2, 5]);   // by hand: after p01 p10 p12 p13 p16 p18 p19; before p02; same p03; no B ok p04 p08 p11; short p05 p21; unknown p06 p07 p09 p17 p20
    }
  } finally { await pool.query('DROP TABLE IF EXISTS cce_o1btest').catch(() => {}); await pool.end(); }
});
