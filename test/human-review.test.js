// Row F1 tests: human review decisions. Pure part always runs; the PostgreSQL part needs SMOKE_DATABASE_URL (a throwaway database).
// Run: node --test test/human-review.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execFileSync } = require('child_process');
const { createSchema } = require('../schema');
const { register: registerRegistry } = require('../registry-schema');
const { register, appendDecision, humanReviews, checkDecision } = require('../human-review');
const { saveDraft, getPattern, listPatterns } = require('../registry');

const url = process.env.SMOKE_DATABASE_URL;
if (!url) console.log('SKIP human-review PostgreSQL part: SMOKE_DATABASE_URL is not set, nothing was checked on PostgreSQL.');

const S = 'http://snomed.info/sct', el = (code) => ({ system: S, code });
const DEF = { steps: [el('A'), el('B')], window: 100 };
const cand = (more) => ({ kind: 'hypothesis', title: 'A then B', definition: DEF, evidence: { stats: { a: 30 }, stat_status: 'ok' }, ...more });
const dec = (id, version, evidence_id, more) => ({ pattern_id: id, version, evidence_id, decision: 'verified', limitations_ack: true, note: 'checked', ...more });

test('selftest passes', () => {
  assert.match(execFileSync('node', [path.join(__dirname, '..', 'human-review.js'), '--selftest']).toString(), /selftest: ok/);
});

test('registers after the registry in the schema and passes the safety check', () => {
  const s = register(registerRegistry(createSchema()));
  assert.throws(() => register(s), /twice/);
});

test('a decision without a run id, a reviewer or the limitations tick is refused before any SQL', async () => {
  let touched = false;
  const pool = { connect: async () => { touched = true; throw new Error('no SQL expected'); } };
  const ok = dec('PAT-000001', 1, '3');
  await assert.rejects(appendDecision(pool, { ...ok, evidence_id: undefined }, 'sita'), /evidence_id/);
  await assert.rejects(appendDecision(pool, ok, ''), /reviewer/);
  await assert.rejects(appendDecision(pool, { ...ok, limitations_ack: false }, 'sita'), /limitations/);
  assert.strictEqual(touched, false);
  assert.strictEqual(checkDecision(ok, 'sita').evidence_id, '3');
});

async function fresh() {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url });
  await pool.query('DROP TABLE IF EXISTS pa_review_human, pa_evidence, pa_pattern_version, pa_pattern CASCADE; DROP SEQUENCE IF EXISTS pa_pattern_seq');   // throwaway database only
  await register(registerRegistry(createSchema())).run(pool);
  return pool;
}

test('PostgreSQL F1: a decision is stored pinned to version and run, with reviewer and time; the schema step can be repeated', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    await register(registerRegistry(createSchema())).run(pool);                                  // repeat: nothing breaks
    const p = await saveDraft(pool, cand(), 'avi');
    const r = await appendDecision(pool, dec(p.id, 1, p.evidence_id), 'sita', { requireSecond: false });
    assert.deepStrictEqual([r.pattern_id, r.version, r.evidence_id, r.decision, r.reviewer], [p.id, 1, p.evidence_id, 'verified', 'sita']);
    const row = (await pool.query('SELECT * FROM pa_review_human')).rows[0];
    assert.deepStrictEqual([row.pattern_id, row.version, String(row.evidence_id), row.decision, row.note, row.limitations_ack, row.reviewer], [p.id, 1, p.evidence_id, 'verified', 'checked', true, 'sita']);
    assert.ok(row.created_at instanceof Date);
  } finally { await pool.end(); }
});

test('PostgreSQL F1: append-only (UPDATE, DELETE, TRUNCATE refused) and the database itself refuses a verified row without the tick or a run of another pattern', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const p = await saveDraft(pool, cand(), 'avi');
    const other = await saveDraft(pool, cand({ title: 'other', definition: { steps: [el('B'), el('A')], window: 100 } }), 'avi');
    await appendDecision(pool, dec(p.id, 1, p.evidence_id), 'sita', { requireSecond: false });
    await assert.rejects(pool.query("UPDATE pa_review_human SET decision = 'rejected'"), /append-only/);
    await assert.rejects(pool.query('DELETE FROM pa_review_human'), /append-only/);
    await assert.rejects(pool.query('TRUNCATE pa_review_human'), /append-only/);
    const ins = (vals) => pool.query('INSERT INTO pa_review_human (pattern_id, version, evidence_id, decision, limitations_ack, reviewer) VALUES ($1, $2, $3, $4, $5, $6)', vals);
    await assert.rejects(ins([p.id, 1, p.evidence_id, 'verified', false, 'sita']), /check/i);             // no tick
    await assert.rejects(ins([p.id, 1, p.evidence_id, 'verified', true, '']), /check/i);                  // no reviewer
    await assert.rejects(ins([p.id, 1, other.evidence_id, 'verified', true, 'sita']), /foreign key/i);    // a run of another pattern
    await assert.rejects(ins([p.id, 2, p.evidence_id, 'rejected', false, 'sita']), /foreign key/i);       // a version that does not match the run
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_review_human')).rows[0].n, 1);
  } finally { await pool.end(); }
});

test('PostgreSQL F1: only the current version and its latest run can be reviewed; each refusal writes nothing', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const p = await saveDraft(pool, cand(), 'avi');
    const again = await saveDraft(pool, cand({ pattern_id: p.id, kind: undefined }), 'avi');             // same definition, a second run on version 1
    assert.strictEqual(again.new_version, false);
    await assert.rejects(appendDecision(pool, dec(p.id, 1, p.evidence_id), 'sita', { requireSecond: false }), (e) => e.code === 'stale' && /latest/.test(e.message));   // the older run
    const v2 = await saveDraft(pool, cand({ pattern_id: p.id, kind: undefined, definition: { steps: [el('A'), el('B')], window: 200 } }), 'avi');
    await assert.rejects(appendDecision(pool, dec(p.id, 1, again.evidence_id), 'sita', { requireSecond: false }), (e) => e.code === 'stale' && /current version/.test(e.message));   // an old version
    await assert.rejects(appendDecision(pool, dec('PAT-999999', 1, '1'), 'sita', { requireSecond: false }), (e) => e.code === 'not_found');
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_review_human')).rows[0].n, 0);
    await appendDecision(pool, dec(p.id, 2, v2.evidence_id), 'sita', { requireSecond: false });
  } finally { await pool.end(); }
});

test('PostgreSQL F1 second-reviewer rule (PD-18): with the rule on, the creator cannot verify but may reject; off by default', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const p = await saveDraft(pool, cand(), 'avi');
    const was = process.env.REQUIRE_SECOND_REVIEWER;
    try {
      delete process.env.REQUIRE_SECOND_REVIEWER;
      assert.strictEqual((await appendDecision(pool, dec(p.id, 1, p.evidence_id), 'avi')).reviewer, 'avi');                   // default: allowed
      process.env.REQUIRE_SECOND_REVIEWER = 'true';
      await assert.rejects(appendDecision(pool, dec(p.id, 1, p.evidence_id), 'avi'), (e) => e.code === 'second_reviewer');    // env switch read at call time
      await assert.rejects(appendDecision(pool, dec(p.id, 1, p.evidence_id), 'AVI'), (e) => e.code === 'second_reviewer');
      await appendDecision(pool, dec(p.id, 1, p.evidence_id, { decision: 'rejected', limitations_ack: false }), 'avi');       // rejecting your own is fine
      await appendDecision(pool, dec(p.id, 1, p.evidence_id), 'sita');                                                        // a second person verifies
    } finally { if (was === undefined) delete process.env.REQUIRE_SECOND_REVIEWER; else process.env.REQUIRE_SECOND_REVIEWER = was; }
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_review_human')).rows[0].n, 3);
  } finally { await pool.end(); }
});

test('PostgreSQL F1: the loader feeds the lifecycle (Human Verified; newest decision wins; a new run needs a new decision)', { skip: !url && 'no SMOKE_DATABASE_URL' }, async () => {
  const pool = await fresh();
  try {
    const reviews = (ids) => humanReviews(pool, ids);
    const p = await saveDraft(pool, cand(), 'avi');
    assert.strictEqual((await getPattern(pool, p.id, { reviews })).lifecycle.label, 'Draft');
    await appendDecision(pool, dec(p.id, 1, p.evidence_id), 'sita', { requireSecond: false });
    let g = await getPattern(pool, p.id, { reviews });
    assert.strictEqual(g.lifecycle.label, 'Human Verified');
    assert.deepStrictEqual([g.lifecycle.basis.reviewer, g.lifecycle.basis.version, g.lifecycle.basis.evidence_id], ['sita', 1, p.evidence_id]);   // reviewer, version and run id all present
    await appendDecision(pool, dec(p.id, 1, p.evidence_id, { decision: 'needs_investigation', limitations_ack: false, note: 'odd' }), 'ram', { requireSecond: false });
    assert.strictEqual((await getPattern(pool, p.id, { reviews })).lifecycle.label, 'Needs Investigation');                  // the newest decision counts; the old row is still there
    assert.strictEqual((await pool.query('SELECT count(*)::int AS n FROM pa_review_human')).rows[0].n, 2);
    await appendDecision(pool, dec(p.id, 1, p.evidence_id), 'sita', { requireSecond: false });
    await saveDraft(pool, cand({ pattern_id: p.id, kind: undefined }), 'avi');                                               // a newer run on the same version
    g = await getPattern(pool, p.id, { reviews });
    assert.strictEqual(g.lifecycle.label, 'Revalidation Required');
    const l = await listPatterns(pool, { lifecycle: 'Revalidation Required' }, { reviews });
    assert.deepStrictEqual(l.patterns.map((x) => x.id), [p.id]);
    const h = await humanReviews(pool, [p.id, 'PAT-424242']);
    assert.deepStrictEqual(Object.keys(h), [p.id]);
    assert.deepStrictEqual(h[p.id].human.map((x) => x.decision), ['verified', 'needs_investigation', 'verified']);              // oldest first
    assert.deepStrictEqual(await humanReviews(pool, []), {});
  } finally { await pool.end(); }
});
