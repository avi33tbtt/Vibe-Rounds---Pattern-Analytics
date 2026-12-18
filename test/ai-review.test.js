// Row E2a tests: stored AI reviews. Pure part always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/ai-review.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSchema } = require('../schema');
const { register: registerRegistry } = require('../registry-schema');
const { register: registerHuman } = require('../human-review');
const { register, appendAiReview, aiReviews, checkReview } = require('../ai-review');
const { saveDraft } = require('../registry');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP ai-review PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

const S = 'http://snomed.info/sct', el = (code) => ({ system: S, code });
const DEF = { steps: [el('A'), el('B')], window: 100 };
const cand = (more) => ({ kind: 'hypothesis', title: 'A then B', definition: DEF, evidence: { stats: { a: 30 }, stat_status: 'ok' }, ...more });
const H = 'b'.repeat(64);
const OUT = { plausibility: 'questionable', terminology_check: { result: 'partly', notes: 'n' }, interpretation: 'order only', possible_confounders: ['age'], contradicting_considerations: [], literature_comparison: 'my recollection', suggested_followups: [] };
const rev = (id, version, evidence_id, more) => ({ pattern_id: id, version, evidence_id, status: 'ok', output: OUT, flags: [], model: 'm1', prompt_version: 'PAR-1', preview_hash: H, ...more });

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'ai-review.js'), '--selftest']).toString(), /selftest: ok/);
});

test('registers after the registry in the schema and passes the safety check', () => {
  const s = register(registerRegistry(createSchema()));
  assert.throws(() => register(s), /twice/);
});

test('a review without a run id, a user, a model, a prompt version or a preview hash is refused before any SQL', async () => {
  let touched = false;
  const pool = { connect: async () => { touched = true; throw new Error('no SQL expected'); } };
  const ok = rev('PAT-000001', 1, '3');
  await assert.rejects(appendAiReview(pool, { ...ok, evidence_id: undefined }, 'sita'), /evidence_id/);
  await assert.rejects(appendAiReview(pool, ok, ''), /signed-in/);
  await assert.rejects(appendAiReview(pool, { ...ok, model: '' }, 'sita'), /model/);
  await assert.rejects(appendAiReview(pool, { ...ok, prompt_version: undefined }, 'sita'), /prompt_version/);
  await assert.rejects(appendAiReview(pool, { ...ok, preview_hash: 'xyz' }, 'sita'), /preview_hash/);
  assert.strictEqual(touched, false);
  assert.strictEqual(checkReview(ok, 'sita').plausibility, 'questionable');
});

test('an ok review needs a valid plausibility; an error review stores no output and no plausibility', () => {
  assert.throws(() => checkReview(rev('PAT-000001', 1, '3', { output: { ...OUT, plausibility: 'maybe' } }), 'sita'), /plausibility/);
  assert.throws(() => checkReview(rev('PAT-000001', 1, '3', { status: 'error', error: 'x' }), 'sita'), /no output/);
  const e = checkReview(rev('PAT-000001', 1, '3', { status: 'error', output: undefined, error: 'reply was not JSON' }), 'sita');
  assert.deepStrictEqual([e.output, e.plausibility, e.error], [null, null, 'reply was not JSON']);
});

test('the loader returns reviews grouped by pattern, oldest first, and does no SQL for an empty list', async () => {
  assert.deepStrictEqual(await aiReviews({ query: async () => { throw new Error('no SQL'); } }, []), {});
  const rows = [{ id: '1', pattern_id: 'PAT-000001' }, { id: '2', pattern_id: 'PAT-000001' }];
  let sql = '';
  const g = await aiReviews({ query: async (q) => { sql = q; return { rows }; } }, ['PAT-000001']);
  assert.deepStrictEqual(g['PAT-000001'].ai.map((x) => x.id), ['1', '2']);
  assert.ok(/ORDER BY r\.id/.test(sql) && /\$1::text\[\]/.test(sql));
});

async function fresh() {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  await pool.query('DROP TABLE IF EXISTS pa_review_ai, pa_review_human, pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');   // throwaway database only
  await register(registerHuman(registerRegistry(createSchema()))).run(pool);
  return pool;
}

test('PostgreSQL E2a: a review is stored pinned to version and run; an error row has no output; the step can be repeated', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    await register(registerHuman(registerRegistry(createSchema()))).run(pool);
    const p = await saveDraft(pool, cand(), 'avi');
    const a = await appendAiReview(pool, rev(p.id, 1, p.evidence_id, { flags: [{ type: 'causal', field: 'interpretation', text: 'causes' }] }), 'sita');
    assert.deepStrictEqual([a.pattern_id, a.version, a.evidence_id, a.status, a.plausibility], [p.id, 1, p.evidence_id, 'ok', 'questionable']);
    await appendAiReview(pool, rev(p.id, 1, p.evidence_id, { status: 'error', output: undefined, error: 'reply was not JSON' }), 'sita');
    const g = await aiReviews(pool, [p.id, 'PAT-424242']);
    assert.deepStrictEqual(Object.keys(g), [p.id]);
    assert.deepStrictEqual(g[p.id].ai.map((x) => x.status), ['ok', 'error']);
    assert.strictEqual(g[p.id].ai[0].output.plausibility, 'questionable');
    assert.strictEqual(g[p.id].ai[0].flags[0].type, 'causal');
    assert.strictEqual(g[p.id].ai[1].output, null);
    assert.ok(g[p.id].ai[0].created_at instanceof Date);
  } finally { await pool.end(); }
});

test('PostgreSQL E2a: append-only, and the database itself refuses a bad hash, a mixed status or a run of another pattern', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const p = await saveDraft(pool, cand(), 'avi');
    const other = await saveDraft(pool, cand({ title: 'other', definition: { steps: [el('B'), el('A')], window: 100 } }), 'avi');
    await appendAiReview(pool, rev(p.id, 1, p.evidence_id), 'sita');
    await assert.rejects(pool.query("UPDATE pa_review_ai SET status = 'error'"), /append-only/);
    await assert.rejects(pool.query('DELETE FROM pa_review_ai'), /append-only/);
    await assert.rejects(pool.query('TRUNCATE pa_review_ai'), /append-only/);
    const ins = (v) => pool.query('INSERT INTO pa_review_ai (pattern_id, version, evidence_id, status, output, plausibility, error, model, prompt_version, preview_hash, created_by) VALUES ($1, 1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10)', v);
    const okRow = [p.id, p.evidence_id, 'ok', '{"plausibility":"plausible"}', 'plausible', null, 'm', 'PAR-1', H, 'sita'];
    await assert.rejects(ins(okRow.map((x, i) => (i === 8 ? 'nothex' : x))), /check/i);                          // bad hash
    await assert.rejects(ins(okRow.map((x, i) => (i === 3 ? null : x))), /check/i);                             // ok without output
    await assert.rejects(ins(okRow.map((x, i) => (i === 2 ? 'error' : x))), /check/i);                          // error with output
    await assert.rejects(ins(okRow.map((x, i) => (i === 1 ? other.evidence_id : x))), /foreign key/i);          // a run of another pattern
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_review_ai')).rows[0].n, 1);
  } finally { await pool.end(); }
});

test('PostgreSQL E2a: only the current version and its latest run can be reviewed; each refusal writes nothing', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const p = await saveDraft(pool, cand(), 'avi');
    const again = await saveDraft(pool, cand({ pattern_id: p.id, kind: undefined }), 'avi');
    await assert.rejects(appendAiReview(pool, rev(p.id, 1, p.evidence_id), 'sita'), (e) => e.code === 'stale' && /latest/.test(e.message));
    const v2 = await saveDraft(pool, cand({ pattern_id: p.id, kind: undefined, definition: { steps: [el('A'), el('B')], window: 200 } }), 'avi');
    await assert.rejects(appendAiReview(pool, rev(p.id, 1, again.evidence_id), 'sita'), (e) => e.code === 'stale' && /current version/.test(e.message));
    await assert.rejects(appendAiReview(pool, rev('PAT-999999', 1, '1'), 'sita'), (e) => e.code === 'not_found');
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_review_ai')).rows[0].n, 0);
    await appendAiReview(pool, rev(p.id, 2, v2.evidence_id), 'sita');
  } finally { await pool.end(); }
});

test('E4: the loader works stale out in SQL (current version and latest run of it), never stores it', async () => {
  let sql = '';
  await aiReviews({ query: async (q) => { sql = q; return { rows: [] }; } }, ['PAT-000001']);
  assert.ok(/AS stale/.test(sql) && /r\.version <> p\.current_version/.test(sql) && /IS DISTINCT FROM \(SELECT max\(e\.id\)/.test(sql) && /e\.version = p\.current_version/.test(sql));
  assert.ok(!/UPDATE|INSERT|DELETE/i.test(sql));
});
