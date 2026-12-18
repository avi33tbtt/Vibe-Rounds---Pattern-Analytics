// Row PJ2 tests: chunked work by patient bucket. The PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/chunked.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const C = require('../chunked');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP chunked PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'chunked.js'), '--selftest']).toString(), /selftest: ok/);
});

// 300 patients, some with many rows; three codes
const ROWS = [];
for (let p = 0; p < 300; p++) for (let i = 0; i < 1 + (p % 5); i++) ROWS.push({ patient: `p${p}`, code: ['a', 'b', 'c'][(p + i) % 3] });

// rows and DISTINCT patients per code, for the rows given
function tally(rows) {
  const out = { rows: {}, patients: {} }, seen = {};
  for (const r of rows) {
    out.rows[r.code] = (out.rows[r.code] || 0) + 1;
    seen[r.code] = seen[r.code] || new Set(); seen[r.code].add(r.patient);
  }
  for (const k of Object.keys(seen)) out.patients[k] = seen[k].size;
  return out;
}

test('chunked result equals the unchunked one, distinct patients too, for any bucket count', async () => {
  const whole = tally(ROWS);
  assert.ok(Object.values(whole.patients).every((n) => n > 50), 'the fixture has many patients per code');
  for (const buckets of [1, 2, 7, 16, 256]) {
    const r = await C.runChunked({ buckets, work: async (b, n) => tally(ROWS.filter((x) => C.bucketOf(x.patient, n) === b)) });
    assert.deepStrictEqual(r.result, whole, `buckets=${buckets}`);
    assert.deepStrictEqual([r.stopped, r.done, r.total], [false, buckets, buckets]);
  }
});

test('every patient is in exactly one bucket, and the split is not lopsided', () => {
  const n = 8, hits = new Array(n).fill(0);
  for (let p = 0; p < 4000; p++) { const b = C.bucketOf(`patient-${p}`, n); assert.ok(b >= 0 && b < n); hits[b]++; }
  assert.ok(hits.every((h) => h > 350 && h < 650), hits.join());
  assert.strictEqual(C.bucketOf('p1', 8), C.bucketOf('p1', 8));
});

test('progress is reported before the first chunk and after each; the merged counts so far come with it', async () => {
  const seen = [];
  await C.runChunked({ buckets: 3, work: async () => ({ n: 2 }), onProgress: (p) => seen.push([p.done, p.total, p.merged]) });
  assert.deepStrictEqual(seen, [[0, 3, undefined], [1, 3, { n: 2 }], [2, 3, { n: 4 }], [3, 3, { n: 6 }]]);
});

test('the event loop gets a turn between chunks', async () => {
  const log = []; let timer;
  const competitor = () => { log.push('other'); timer = setImmediate(competitor); };
  timer = setImmediate(competitor);
  await C.runChunked({ buckets: 4, work: async (b) => { log.push(`chunk${b}`); return { n: 1 }; } });
  clearImmediate(timer);
  const chunks = log.map((x, i) => [x, i]).filter(([x]) => x.startsWith('chunk')).map(([, i]) => i);
  assert.strictEqual(chunks.length, 4);
  for (let i = 1; i < chunks.length; i++) assert.ok(log.slice(chunks[i - 1] + 1, chunks[i]).includes('other'), `something else ran before chunk ${i}`);
  let yields = 0;
  await C.runChunked({ buckets: 5, work: async () => ({ n: 1 }), yieldTurn: async () => { yields++; } });
  assert.strictEqual(yields, 4);                                                   // between chunks, not after the last
});

test('a stop request ends the run before the next chunk and says so', async () => {
  const ran = []; let stop = false;
  const r = await C.runChunked({ buckets: 6, work: async (b) => { ran.push(b); if (b === 2) stop = true; return { n: 1 }; }, shouldStop: () => stop });
  assert.deepStrictEqual(ran, [0, 1, 2]);
  assert.deepStrictEqual([r.stopped, r.done, r.total, r.result], [true, 3, 6, { n: 3 }]);
  const none = await C.runChunked({ buckets: 3, work: async () => assert.fail('must not run'), shouldStop: () => true });
  assert.deepStrictEqual([none.stopped, none.done, none.result], [true, 0, undefined]);
});

test('a failing chunk stops the run and the error reaches the caller; bad input is refused', async () => {
  const ran = [];
  await assert.rejects(C.runChunked({ buckets: 5, work: async (b) => { ran.push(b); if (b === 1) throw new Error('boom'); return { n: 1 }; } }), /boom/);
  assert.deepStrictEqual(ran, [0, 1]);
  await assert.rejects(C.runChunked({ buckets: 0, work: async () => ({}) }), /buckets/);
  await assert.rejects(C.runChunked({ buckets: 300, work: async () => ({}) }), /buckets/);
  await assert.rejects(C.runChunked({ buckets: 2 }), /work must be a function/);
  await assert.rejects(C.runChunked({ buckets: 2, work: async () => ({ list: [1] }) }), /counts/);   // lists cannot be added up
  assert.throws(() => C.bucketClause('patient; DROP TABLE x', 4, 0), /Invalid column/);
  assert.throws(() => C.bucketClause('patient', 4, 4), /out of range/);
});

test('PostgreSQL: the SQL split puts every patient in exactly one bucket and sums to the unchunked counts', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const { Client } = require('pg');
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('CREATE TEMP TABLE ev (patient text, code text)');
    for (const r of ROWS) await db.query('INSERT INTO ev VALUES ($1, $2)', [r.patient, r.code]);
    await db.query("INSERT INTO ev VALUES (NULL, 'a')");                           // a row without a patient lands in one bucket too
    const count = async (where, params = []) => {
      const { rows } = await db.query(`SELECT code, count(*)::int AS rows, count(DISTINCT patient)::int AS patients FROM ev WHERE ${where} GROUP BY code`, params);
      const out = { rows: {}, patients: {} };
      for (const r of rows) { out.rows[r.code] = r.rows; out.patients[r.code] = r.patients; }
      return out;
    };
    const whole = await count('true');
    for (const buckets of [1, 5, 16]) {
      const r = await C.runChunked({ buckets, work: async (b, n) => { const c = C.bucketClause('patient', n, b); return count(c.text, c.params); } });
      assert.deepStrictEqual(r.result, whole, `buckets=${buckets}`);
    }
    // disjoint: a patient is never counted in two buckets
    const per = [];
    for (let b = 0; b < 4; b++) { const c = C.bucketClause('patient', 4, b); per.push((await db.query(`SELECT DISTINCT patient FROM ev WHERE patient IS NOT NULL AND ${c.text}`, c.params)).rows.map((x) => x.patient)); }
    const all = per.flat();
    assert.strictEqual(all.length, new Set(all).size);
    assert.strictEqual(all.length, 300);
    // the column goes in as a checked name and the numbers as parameters
    const c = C.bucketClause('ev.patient', 4, 1, 3);
    assert.ok(/\$3::int\) = \$4::int/.test(c.text) && !/\b1\b\)?$/.test(c.text));
  } finally { await db.end(); }
});
