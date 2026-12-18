// VibeRounds Pattern Analytics: stored summaries of one batch (row PF6, plan §4, rule 10). Table: batch_summary.
// A batch never changes after import, so slow read-only results (dictionary, missingness, lab flags) can be calculated once and
// stored with the dataset hash they were calculated from (cce-quality.js datasetVersion). A summary whose hash differs from the
// current hash is stale and is never served (PF9).
// - put(pool, ...) writes with the OWNER pool (upsert: one row per batch and kind). The read-only role cannot write.
// - get(db, ...) and fresh(db, ...) read with the READ-ONLY pool. Only parameterised SQL.
// - Counts and labels only: a payload that holds a record key (patient id, resource id, resource JSON, birth date) is refused.
// - Row PF7: refresh() calculates the dictionary and missingness once per dataset hash and stores them; a different hash recalculates.
//   Row PF8: lab-flag counts the same way (the shape of /api/elements/labs). The live query stays the fallback (PF9 serves from here only when the hash is current).
// Self-test: node batch-summary.js --selftest
'use strict';

const { validSuffix } = require('./fhir-tables');
const { missingness, datasetVersion } = require('./cce-quality');
const { labFlags } = require('./cce-flags');

const KINDS = Object.freeze(['dictionary', 'missingness', 'lab_flags']);
const MAX_BYTES = 2 * 1024 * 1024;
const FORBIDDEN_KEYS = Object.freeze(['patient_id', 'patient_ids', 'patient', 'fhir_resource_id', 'json_content', 'birth_date']);
const HASH = /^[0-9a-f]{64}$/;

const STATEMENTS = Object.freeze([
  `CREATE TABLE IF NOT EXISTS batch_summary (
     batch text NOT NULL CHECK (batch <> ''),
     kind text NOT NULL CHECK (kind <> ''),
     dataset_hash text NOT NULL CHECK (dataset_hash ~ '^[0-9a-f]{64}$'),
     payload jsonb NOT NULL,
     computed_at timestamptz NOT NULL DEFAULT now(),
     PRIMARY KEY (batch, kind))`
]);

function register(schema) { schema.register('batch-summary', [...STATEMENTS]); return schema; }

const UPSERT = `INSERT INTO batch_summary (batch, kind, dataset_hash, payload) VALUES ($1, $2, $3, $4::jsonb)
  ON CONFLICT (batch, kind) DO UPDATE SET dataset_hash = EXCLUDED.dataset_hash, payload = EXCLUDED.payload, computed_at = now()
  RETURNING batch, kind, dataset_hash, computed_at`;
const SELECT = 'SELECT batch, kind, dataset_hash, payload, computed_at FROM batch_summary WHERE batch = $1 AND kind = $2';

function checkKey(batch, kind) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  if (!KINDS.includes(kind)) throw new Error('Unknown summary kind');
}

function recordKey(x, depth = 0) {
  if (depth > 30) return 'too deep';
  if (Array.isArray(x)) { for (const v of x) { const k = recordKey(v, depth + 1); if (k) return k; } return null; }
  if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) { if (FORBIDDEN_KEYS.includes(k.toLowerCase())) return k; const r = recordKey(v, depth + 1); if (r) return r; }
  }
  return null;
}

// Throws on anything that is not a small object or array of counts and labels. Returns the JSON text to store.
function checkPayload(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('The summary must be an object or an array');
  const text = JSON.stringify(payload);
  if (text.length > MAX_BYTES) throw new Error('The summary is too large');
  const bad = recordKey(JSON.parse(text));
  if (bad) throw new Error(`A summary holds counts and labels only, not record data (${bad})`);
  return text;
}

// Owner pool. One row per (batch, kind); a new calculation replaces the old one.
async function put(pool, { batch, kind, hash, payload }) {
  checkKey(batch, kind);
  if (!HASH.test(String(hash))) throw new Error('Invalid dataset hash');
  const { rows } = await pool.query(UPSERT, [batch, kind, hash, checkPayload(payload)]);
  return rows[0];
}

// Read-only pool. The stored row, or null.
async function get(db, batch, kind) {
  checkKey(batch, kind);
  const { rows } = await db.query(SELECT, [batch, kind]);
  return rows[0] || null;
}

// Stale = nothing stored, or stored for a different dataset hash.
function isStale(row, currentHash) { return !row || row.dataset_hash !== currentHash; }

// The stored row only when it was calculated from the current dataset; else null.
async function fresh(db, batch, kind, currentHash) {
  const row = await get(db, batch, kind);
  return isStale(row, currentHash) ? null : row;
}

// Row PF7. The answer parts, in the same shape the elements routes send them.
const COMPUTED = Object.freeze(['dictionary', 'missingness', 'lab_flags']);

async function calculate(db, batch, kind) {
  checkKey(batch, kind);
  if (kind === 'dictionary') {
    const { LIMIT, dictionarySql } = require('./elements-routes');   // required here: elements-routes will require this file (PF9)
    const { rows } = await db.query(dictionarySql(batch));
    return { elements: rows.slice(0, LIMIT), truncated: rows.length > LIMIT };
  }
  if (kind === 'missingness') return { missingness: await missingness(db, batch) };
  if (kind === 'lab_flags') {   // one entry per lab element, as /api/elements/labs sends it (PF8)
    const labs = await labFlags(db, batch);
    return { labs: [...labs.entries()].map(([k, v]) => { const [system, code] = k.split('\n'); return { resource: 'Observation', system, code, flags: v.flags, range_sources: v.range_sources }; }) };
  }
  throw new Error('This summary is not calculated here yet');
}

// readDb: read-only pool (reads the batch and the stored rows). ownerPool: writes the summaries.
// The dataset hash is taken first, so data that changes while a summary is calculated leaves it stale, never wrongly current.
// A summary stored for the current hash is returned as it is (cached: true); otherwise it is calculated and replaced.
async function refresh(readDb, ownerPool, batch, kinds = COMPUTED) {
  if (!validSuffix(batch)) throw new Error('Invalid batch id');
  const { hash } = await datasetVersion(readDb, batch);
  const summaries = {};
  for (const kind of kinds) {
    if (!COMPUTED.includes(kind)) throw new Error('This summary is not calculated here yet');
    const row = await fresh(readDb, batch, kind, hash);
    if (row) { summaries[kind] = { payload: row.payload, dataset_hash: row.dataset_hash, computed_at: row.computed_at, cached: true }; continue; }
    const payload = await calculate(readDb, batch, kind);
    const saved = await put(ownerPool, { batch, kind, hash, payload });
    summaries[kind] = { payload, dataset_hash: hash, computed_at: saved.computed_at, cached: false };
  }
  return { batch, hash, summaries };
}

module.exports = { KINDS, COMPUTED, STATEMENTS, FORBIDDEN_KEYS, register, put, get, isStale, fresh, checkPayload, calculate, refresh };

async function selftest() {
  const assert = require('assert');
  const H = (c) => c.repeat(64);
  const sent = [];
  let stored = null;
  const db = { query: async (sql, p) => { sent.push([sql, p]); return { rows: /^INSERT/.test(sql) ? (stored = { batch: p[0], kind: p[1], dataset_hash: p[2], payload: JSON.parse(p[3]), computed_at: 't' }, [stored]) : stored ? [stored] : [] }; } };
  assert.strictEqual(await get(db, 'demo', 'dictionary'), null);
  const r = await put(db, { batch: 'demo', kind: 'dictionary', hash: H('a'), payload: { elements: [{ code: 'x', count: 3 }] } });
  assert.deepStrictEqual([r.batch, r.kind, r.dataset_hash], ['demo', 'dictionary', H('a')]);
  assert.ok(sent.every(([sql, p]) => /\$1/.test(sql) && Array.isArray(p)) && !sent.some(([sql]) => sql.includes('demo')), 'parameterised only');
  assert.strictEqual((await fresh(db, 'demo', 'dictionary', H('a'))).payload.elements[0].count, 3);
  assert.strictEqual(await fresh(db, 'demo', 'dictionary', H('b')), null);          // changed data: stale
  assert.strictEqual(isStale(null, H('a')), true);
  assert.strictEqual(isStale({ dataset_hash: H('a') }, H('a')), false);
  await assert.rejects(put(db, { batch: 'x;drop', kind: 'dictionary', hash: H('a'), payload: {} }), /Invalid batch/);
  await assert.rejects(put(db, { batch: 'demo', kind: 'nope', hash: H('a'), payload: {} }), /Unknown summary kind/);
  await assert.rejects(put(db, { batch: 'demo', kind: 'dictionary', hash: 'zz', payload: {} }), /Invalid dataset hash/);
  for (const bad of [null, 'text', 7, { a: [{ patient_id: 'p1' }] }, { json_content: {} }, [{ x: { Birth_Date: '1980-01-01' } }]]) await assert.rejects(put(db, { batch: 'demo', kind: 'missingness', hash: H('a'), payload: bad }), /object or an array|counts and labels only/);
  await assert.rejects(put(db, { batch: 'demo', kind: 'missingness', hash: H('a'), payload: { big: 'x'.repeat(MAX_BYTES) } }), /too large/);
  await assert.rejects(calculate(db, 'demo', 'nope'), /Unknown summary kind/);
  await assert.rejects(refresh(db, db, 'x;drop'), /Invalid batch/);
  const { createSchema } = require('./schema');
  register(createSchema());   // passes the schema safety check
  console.log('batch-summary.js selftest: ok');
}

if (require.main === module && process.argv.includes('--selftest')) selftest().catch((e) => { console.error(e); process.exit(1); });
