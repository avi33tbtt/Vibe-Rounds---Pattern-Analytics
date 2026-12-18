// VibeRounds Pattern Analytics: run heavy work in patient-bucket chunks (row PJ2, TRACKER rule 10).
// Every patient belongs to exactly one bucket, so the work for one bucket sees whole patients and counts, including DISTINCT patients,
// add up across buckets to the unchunked answer. Between chunks the event loop gets a turn, progress is reported, and a cancel stops the run.
// - runChunked(...): the loop. `work(bucket, buckets)` returns a partial of counts; partials are merged with mergeCounts (or your own `merge`).
// - bucketOf(patientId, buckets): the bucket of a patient in JavaScript (for data already in memory).
// - bucketClause(column, buckets, bucket, first): the same split inside SQL, parameterised (`hashtext`, stable for one database).
//   The two splits are different functions: use one of them for a whole run, never both.
// Progress and partials are for the caller to pass on (jobs.js): the partial must be masked by the caller before it is shown.
// Self-test: node chunked.js --selftest
'use strict';

const crypto = require('crypto');

const DEFAULT_BUCKETS = 16;
const MAX_BUCKETS = 256;
const IDENT = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/i;

function checkBuckets(n) {
  if (!Number.isInteger(n) || n < 1 || n > MAX_BUCKETS) throw new RangeError(`buckets must be a whole number from 1 to ${MAX_BUCKETS}`);
}

// 0 .. buckets-1, the same for the same patient and bucket count; a patient without an id goes to bucket 0.
function bucketOf(patientId, buckets = DEFAULT_BUCKETS) {
  checkBuckets(buckets);
  if (patientId === null || patientId === undefined || patientId === '') return 0;
  return crypto.createHash('sha256').update(String(patientId)).digest().readUInt32BE(0) % buckets;
}

// { text, params } for one bucket: text uses $first and $first+1. A column name is checked; values travel as parameters.
function bucketClause(column, buckets, bucket, first = 1) {
  checkBuckets(buckets);
  if (!IDENT.test(String(column))) throw new Error('Invalid column name');
  if (!Number.isInteger(bucket) || bucket < 0 || bucket >= buckets) throw new RangeError('bucket out of range');
  if (!Number.isInteger(first) || first < 1) throw new RangeError('first parameter number');
  return { text: `((hashtext(COALESCE(${column}::text, ''))::bigint & 2147483647) % $${first}::int) = $${first + 1}::int`, params: [buckets, bucket] };
}

const plain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// Numbers add; objects merge key by key; a missing side is the other side. Anything else (text, lists) cannot be added up and is an error.
function mergeCounts(a, b) {
  if (a === undefined) return b === undefined ? undefined : clone(b);
  if (b === undefined) return clone(a);
  if (typeof a === 'number' && typeof b === 'number') return a + b;
  if (plain(a) && plain(b)) {
    const out = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = mergeCounts(a[k], b[k]);
    return out;
  }
  throw new TypeError('Only counts (numbers in objects) can be merged');
}
function clone(x) {
  if (typeof x === 'number') return x;
  if (plain(x)) { const o = {}; for (const k of Object.keys(x)) o[k] = clone(x[k]); return o; }
  throw new TypeError('Only counts (numbers in objects) can be merged');
}

const yieldTurn = () => new Promise((resolve) => setImmediate(resolve));

// Runs work for bucket 0 .. buckets-1 one at a time. Resolves { stopped, done, total, result }:
// stopped is true when shouldStop() said so (result is then what was merged so far and is not the whole answer).
async function runChunked({ work, buckets = DEFAULT_BUCKETS, merge = mergeCounts, onProgress = () => {}, shouldStop = () => false, yieldTurn: turn = yieldTurn }) {
  checkBuckets(buckets);
  if (typeof work !== 'function') throw new TypeError('work must be a function');
  let result;
  onProgress({ done: 0, total: buckets, merged: result });
  for (let b = 0; b < buckets; b++) {
    if (shouldStop()) return { stopped: true, done: b, total: buckets, result };
    result = merge(result, await work(b, buckets));
    onProgress({ done: b + 1, total: buckets, merged: result });
    if (b < buckets - 1) await turn();   // let other requests in between chunks
  }
  return { stopped: false, done: buckets, total: buckets, result };
}

module.exports = { DEFAULT_BUCKETS, MAX_BUCKETS, bucketOf, bucketClause, mergeCounts, runChunked };

async function selftest() {
  const assert = require('assert');
  assert.strictEqual(bucketOf('p1', 16), bucketOf('p1', 16));
  assert.ok([...Array(200).keys()].every((i) => { const b = bucketOf(`p${i}`, 7); return b >= 0 && b < 7; }));
  assert.strictEqual(bucketOf(null, 5), 0);
  assert.throws(() => bucketOf('p', 0), /buckets/);
  assert.deepStrictEqual(mergeCounts({ a: 1, b: { c: 2 } }, { a: 2, b: { d: 1 } }), { a: 3, b: { c: 2, d: 1 } });
  assert.throws(() => mergeCounts({ a: 'x' }, { a: 'y' }), /counts/);
  const c = bucketClause('patient', 4, 2, 3);
  assert.deepStrictEqual([c.params, /\$3::int\) = \$4::int/.test(c.text)], [[4, 2], true]);
  assert.throws(() => bucketClause('patient; DROP', 4, 0), /Invalid column/);
  const seen = [];
  const r = await runChunked({ buckets: 3, work: async (b) => ({ n: 1, b: { [b]: 1 } }), onProgress: (p) => seen.push(p.done) });
  assert.deepStrictEqual([r.stopped, r.done, r.total, r.result, seen], [false, 3, 3, { n: 3, b: { 0: 1, 1: 1, 2: 1 } }, [0, 1, 2, 3]]);
  console.log('chunked.js selftest: ok');
}

if (require.main === module && process.argv.includes('--selftest')) selftest().catch((e) => { console.error(e); process.exit(1); });
